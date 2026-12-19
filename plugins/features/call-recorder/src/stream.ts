import { decode } from './audio.js'

// Media3 writes variable-sized PCM buffers. Keep incomplete 10 ms frames
// across writes, including splits midway through a sample.
export class Packetizer {
  private rest = new Uint8Array(0)
  private rate = 0
  private channels = 0
  flush() {
    const rest = this.rest
    this.rest = new Uint8Array(0)
    if (!this.channels || rest.length < this.channels * 2) return
    const padded = new Uint8Array(this.rate * this.channels / 50)
    padded.set(rest.subarray(0, rest.length - rest.length % (this.channels * 2)))
    return decode(padded, this.rate, this.channels)
  }

  push(bytes: Uint8Array, rate: number, channels: number) {
    if (![8000, 16000, 32000, 44100, 48000].includes(rate) || ![1, 2].includes(channels))
      throw Error('Unsupported stream layout')
    if (rate !== this.rate || channels !== this.channels) this.rest = new Uint8Array(0)
    this.rate = rate
    this.channels = channels
    const data = new Uint8Array(this.rest.length + bytes.length)
    data.set(this.rest)
    data.set(bytes, this.rest.length)
    const stride = rate * channels / 50
    const result: Int16Array[] = []
    let i = 0
    for (; i + stride <= data.length; i += stride)
      result.push(decode(data.subarray(i, i + stride), rate, channels))
    this.rest = data.slice(i)
    return result
  }
}

export function isStream(owner: JavaObject) {
  return !!owner.getField('isRtmpStream') || !!owner.call('getGroupCall')?.getField('rtmp_stream')
}

// Media3 requires player access on its own application looper.
export function streamSession(owner: JavaObject): Promise<number> {
  const host = owner.getField('rtmpStreamPlayer')
  const handler = host?.getField('handler')
  if (!handler) throw Error('No stream handler')
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Player timeout')), 1500)
    const task = inu.jvm.runnable(() => {
      clearTimeout(timer)
      try {
        const id = host.getField('player')?.call('getAudioSessionId')
        if (!Number.isInteger(id) || id <= 0) throw Error('No active audio session')
        resolve(id)
      } catch (e) { reject(e) }
    })
    if (!handler.call('post', task)) {
      clearTimeout(timer)
      reject(Error('Player stopped'))
    }
  })
}
