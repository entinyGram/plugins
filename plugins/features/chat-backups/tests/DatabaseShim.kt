package android.database.sqlite
import java.sql.*
import java.io.*
class SQLiteDatabase(val db:Connection):Closeable{
 companion object{const val OPEN_READONLY=1;fun openOrCreateDatabase(f:File,x:Any?)=SQLiteDatabase(DriverManager.getConnection("jdbc:sqlite:"+f.path));fun openDatabase(p:String,x:Any?,y:Int)=openOrCreateDatabase(File(p),x)}
 override fun close()=db.close()
 fun execSQL(q:String,a:Array<Any> = emptyArray()){db.prepareStatement(q).use{s->a.forEachIndexed{i,v->s.setObject(i+1,v)};s.execute()}}
 fun rawQuery(q:String,a:Array<String>):Cursor{val s=db.prepareStatement(q);a.forEachIndexed{i,v->s.setString(i+1,v)};return Cursor(s.executeQuery())}
 fun beginTransaction(){db.autoCommit=false}
 var success=false
 fun setTransactionSuccessful(){success=true}
 fun endTransaction(){if(success)db.commit()else db.rollback()}
 class Cursor(val r:ResultSet):Closeable{fun moveToNext()=r.next();fun getLong(i:Int)=r.getLong(i+1);fun getString(i:Int)=r.getString(i+1);fun getInt(i:Int)=r.getInt(i+1);override fun close()=r.close()}
}
