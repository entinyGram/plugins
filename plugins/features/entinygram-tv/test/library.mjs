import assert from 'node:assert/strict'
import { address, merge, playlist } from '../src/library.ts'

const base = 'https://tv.example/catalog/main.m3u'
const list = playlist('\uFEFF#EXTM3U\r\n#EXTINF:-1 group-title="A,B",خبر\r\n../live.m3u8\r\nhttps://TV.EXAMPLE:443/live.m3u8#duplicate\nfile:///x', base)
assert.deepEqual(list, [{ name: 'خبر', url: 'https://tv.example/live.m3u8', favorite: false }])
list[0].favorite = true
assert.equal(merge(list, playlist('https://tv.example/live.m3u8'))[0].favorite, true)
assert.equal(playlist('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400\nlow.m3u8', base)[0].url, base)
assert.throws(() => playlist('#EXTM3U\n#EXT-X-TARGETDURATION:5\nchunk.ts'))
for (const input of ['http://example.org','file:///a','https://user:pass@tv.example','ftp://a','javascript:alert(1)','x','']) assert.throws(() => address(input))
assert.throws(() => playlist('x'.repeat(262145)))
assert.throws(() => merge([], Array.from({length:301}, (_,i) => ({ url: 'https://tv.example/'+i }))))
assert.throws(() => playlist('<html>\nForbidden\n</html>', base))
assert.throws(() => playlist('Unauthorized', base))
assert.throws(() => playlist('#EXT-X-STREAM-INF:BANDWIDTH=400\nlow.m3u8', base))
assert.equal(playlist('#EXTM3U\n#EXTINF:-1,News\nstream?id=1', base)[0].url, 'https://tv.example/catalog/stream?id=1')
console.log('Playlist and library checks passed')
