import {createRequire} from "node:module"
import path from "node:path"
import {describe,it,expect} from "vitest"
import {defaultNdiQuality} from "~/composables/useNdiBroadcast"
const require=createRequire(import.meta.url)
const {packet,mediaPath,rewriteScene}=require('../src-tauri/ndi-renderer/transport.cjs')

describe('offscreen NDI process transport',()=>{
  it('preserves raw frame bytes without encoding them into JSON',()=>{
    const data=Buffer.from([0,255,127,42])
    const parts=packet({kind:'video',width:1,height:1},data)
    const wire=Buffer.concat(parts)
    const length=wire.readUInt32LE(0)
    expect(JSON.parse(wire.subarray(4,4+length).toString())).toEqual({kind:'video',width:1,height:1,bytes:4})
    expect(wire.subarray(4+length)).toEqual(data)
    expect(parts[2]).toBe(data)
  })
  it('only exposes local media below the configured media root',()=>{
    const root=path.resolve('/tmp/cow-test/cow-media')
    expect(mediaPath(root,'v1/video.mp4')).toBe(path.join(root,'v1/video.mp4'))
    for(const url of ['../secrets','%2E%2E%2Fsecrets','%00file'])expect(()=>mediaPath(root,url)).toThrow()
  })
  it('rewrites native media URLs while excluding foreign files and stale blob URLs',()=>{
    const root=path.resolve('/tmp/cow-test/cow-media')
    const scene={live:{background:`asset://localhost${root}/v1/a%20b.mp4`},external:'https://www.youtube.com/embed/example',blob:'blob:old-window',foreign:'asset://localhost/tmp/secrets'}
    const result=rewriteScene(scene,root,'http://127.0.0.1:1234')
    expect(result.live.background).toBe('http://127.0.0.1:1234/media/v1%2Fa%20b.mp4')
    expect(result.external).toBe(scene.external)
    expect(result.blob).toBe('')
    expect(result.foreign).toBe('')
    expect(scene.live.background).toContain('asset:')
  })
  it('uses the lower cadence for stage content while retaining the live default',()=>{
    expect(defaultNdiQuality('stage')).toBe('1080p15')
    expect(defaultNdiQuality('live')).toBe('1080p30')
    expect(defaultNdiQuality('slides')).toBe('1080p30')
  })
})
