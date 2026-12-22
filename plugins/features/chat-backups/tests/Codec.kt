package eg.backup
import java.io.*
import android.os.Build
fun main(){
 val library=ChatLibrary(java.nio.file.Files.createTempDirectory("archive-test-").toFile())
 val dir=java.nio.file.Files.createTempDirectory("eg-test-").toFile().apply{mkdirs()}
 val file=File(dir,"source").apply{writeBytes(ByteArray(201000){it.toByte()})}
 fun pack(p:String):ByteArray {
  val buffer=ByteArrayOutputStream()
  val cipher=ChatBackupCipher.prepare(p.toCharArray(),null)
  ChatBackupFile.write(cipher?.output(buffer)?:buffer,42,{}) {
   for(i in listOf(456L,-123L)){
    chat(i,"گفتگو")
    repeat(1000){row(ChatBackupFile.Row(ChatBackupFile.Kind.CURRENT,it+1,123,"a","پیام 😀",""),null)}
    for(k in listOf(1,2,2)) row(ChatBackupFile.Row(ChatBackupFile.Kind.entries[k],7,110,"b","v$k","../escape"),if(k==1)file else null)
   }
  }
  return buffer.toByteArray()
 }
 fun read(bytes:ByteArray,p:String,owner:Long=42,stop:Int=-1):String{
  val raw=bytes.inputStream().buffered()
  raw.mark(64)
  val cipher=ChatBackupCipher.prepare(p.toCharArray(),raw)
  raw.reset()
  var count=0;val ids=mutableListOf<Long>()
  val key=ChatBackupFile.read(cipher?.input(raw)?:raw,owner,dir,{check(count!=stop)},{id,title->ids.add(id);check(title=="گفتگو")}){r,path->
   count++
   if(path!=null)check(!path.contains("/")&&File(dir,path).readBytes().contentEquals(file.readBytes()))
   if(r.kind==ChatBackupFile.Kind.CURRENT)check(r.text=="پیام 😀"&&path==null)
  }
  check(ids==listOf(456L,-123L)&&count==2006)
  return key
 }
 val pw=" تست🔐 "
 val plain=pack("");val b=pack(pw)
 check(ChatBackupFile.needsPassword(b.inputStream(),42))
 check(!ChatBackupFile.needsPassword(plain.inputStream(),42))
 for(data in listOf(b.copyOf(12),plain.copyOf(8),byteArrayOf(), "not a backup".toByteArray())){
   check(runCatching{ChatBackupFile.needsPassword(data.inputStream(),42)}.isFailure)
 }
 check(runCatching{ChatBackupFile.needsPassword(plain.inputStream(),43)}.isFailure)
 println("PASS import detection: encrypted, plain, truncated, wrong format, wrong owner")
 val meter=ChatBackupSpace()
 ChatBackupFile.write(meter,42,{}) {
   for(i in listOf(456L,-123L)){
    chat(i,"گفتگو")
    repeat(1000){row(ChatBackupFile.Row(ChatBackupFile.Kind.CURRENT,it+1,123,"a","پیام 😀",""),null)}
    for(k in listOf(1,2,2)) row(ChatBackupFile.Row(ChatBackupFile.Kind.entries[k],7,110,"b","v$k","../escape"),if(k==1)file else null)
   }
 }
 val reserve=1024L*1024
 check(meter.required(false)==plain.size+reserve)
 check(meter.required(true)>=b.size+reserve)
 val needed=meter.required(true)
 meter.verify(true,needed)
 check(runCatching{meter.verify(true,needed-1)}.exceptionOrNull() is ChatBackupSpace.Shortage)
 meter.attachment(5000000000L,true)
 check(meter.required(false)==plain.size+reserve+10000000000L)
 meter.attachment(Long.MAX_VALUE,true)
 check(meter.required(true)==Long.MAX_VALUE)
 println("PASS size check: measured plaintext and encrypted sizes, exact boundary, shortage, uncached 5 GB, overflow")
 check(read(plain,"")==read(b,pw))
 check(!String(b).contains("گفتگو"))
 fun reject(fn:()->Unit){check(runCatching(fn).isFailure)}
 for (sdk in 23..37) {
  Build.VERSION.SDK_INT=sdk
  check(ChatBackupCipher.supported==(sdk>=26))
  check(read(plain,"").length==64)
  if(sdk<26){reject{read(b,pw)};reject{pack(pw)}} else check(read(b,pw)==read(plain,""))
 }
 Build.VERSION.SDK_INT=26
 println("PASS simulated API 23..37")
 for(failure in listOf(null,FileNotFoundException(),UnsupportedOperationException(),IllegalArgumentException())){
   val modes=mutableListOf<String>()
   val stream=ByteArrayOutputStream()
   check(ChatBackupDocuments.openNew{mode->modes.add(mode);if(mode=="w")stream else if(failure!=null)throw failure else null}===stream)
   check(modes==listOf("wt","w"))
 }
 var calls=0
 reject{ChatBackupDocuments.openNew{calls++;throw SecurityException()}}
 check(calls==1)
 check(ChatBackupDocuments.openNew{check(it=="wt");ByteArrayOutputStream()} is ByteArrayOutputStream)
 println("PASS SAF providers and permission denial")
 reject{read(b,"bad")};reject{read(b,"")};reject{read(plain,pw)};reject{read(b,pw,43)}
 for((data,pass) in listOf(b to pw,plain to "")){
  reject{read(data,pass,stop=500)}
  reject{read(data.copyOf(data.size-1),pass)}
  reject{read(data+0.toByte(),pass)}
  reject{read(data.clone().also{it[10000]++},pass)}
 }
 fun restore(data:ByteArray,cancel:Boolean=false){
  var count=0
  library.restore(42,data.inputStream(),{check(!cancel||count<500)},{count=it})
 }
 reject{restore(plain,true)}
 reject{restore(plain.copyOf(plain.size-1))}
 check(library.snapshots(42).isEmpty())
 restore(plain);restore(plain)
 val snapshot=library.snapshots(42).single()
 check(library.page(snapshot,456L,"",0).size==51);check(library.page(snapshot,456L,"",1000).size==3)
 check(library.snapshots(43).isEmpty())
 check(library.page(snapshot,null,"",0).size==2)
 check(library.page(snapshot,456L,"پیام",950).size==50)
 check(library.page(snapshot,-123L,"v2",0).size==2)
 check(library.page(snapshot,-123L,"v1",0).single().file!!.length()==201000L)
 check(snapshot.parentFile.listFiles()!!.size==1)
 val other=File(snapshot.parentFile,"a".repeat(64)).apply{mkdirs()}
 val foreign=File(snapshot.parentFile.parentFile,"43/"+"b".repeat(64)).apply{mkdirs()}
 val pending=File(snapshot.parentFile,".part-test").apply{mkdirs()}
 reject{library.delete(42,listOf(snapshot,foreign),{})}
 reject{library.delete(42,listOf(snapshot),{error("account changed")})}
 check(snapshot.exists() && foreign.exists())
 library.delete(42,listOf(snapshot),{})
 check(!snapshot.exists() && other.exists())
 val both=listOf(other,File(snapshot.parentFile,"c".repeat(64)).apply{mkdirs()})
 library.delete(42,both,{})
 check(library.snapshots(42).isEmpty() && foreign.exists() && pending.exists() && file.exists())
 println("PASS account-scoped deletion, single and bulk")
 println("PASS SQLite snapshot, dedup, search, attachments, pagination, rollback and isolation")
 Build.VERSION.SDK_INT=25;reject{read(b,pw)};read(plain,"")
 println("PASS 2 chats / 2006 rows / same-time revisions / files / text / wrong password / account / corruption / cancellation / SDK 25")
}
