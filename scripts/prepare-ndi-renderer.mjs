#!/usr/bin/env node
// Install the pinned official Electron runtime used only for offscreen NDI.
// No npm dependency is added to the web app. Archives are checksum-verified.
import {existsSync,mkdirSync,readFileSync,writeFileSync,cpSync,rmSync,chmodSync,realpathSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const version='41.2.1'
const project=join(dirname(fileURLToPath(import.meta.url)),'..')
const root=join(project,'src-tauri','ndi-renderer')
const triple=process.env.TAURI_ENV_TARGET_TRIPLE || execFileSync('rustc',['-vV'],{encoding:'utf8'}).match(/^host: (.+)$/m)?.[1]
const platform=triple?.includes('apple-darwin')?'darwin':triple?.includes('windows')?'win32':null
const arch=triple?.startsWith('aarch64')?'arm64':'x64'
if(!platform){console.log('[ndi] Offscreen NDI currently supports macOS and Windows.');process.exit(0)}
// Windows draws NDI in hidden windows of the app itself (src-tauri/src/ndi/inapp.rs),
// so it needs no Electron runtime and no second copy of the frontend.
if(platform==='win32'){console.log('[ndi] Windows renders NDI inside the app; no Electron runtime needed.');process.exit(0)}
const runtime=join(root,'runtime')
const marker=join(runtime,'.cow-runtime')
const identity=`${version}-${platform}-${arch}`
if(!existsSync(marker)||readFileSync(marker,'utf8')!==identity){
  const cache=join(project,'node_modules','.cache','cow-ndi-renderer')
  mkdirSync(cache,{recursive:true})
  const name=`electron-v${version}-${platform}-${arch}.zip`
  const archive=join(cache,name)
  const hashes=join(cache,`SHASUMS256-v${version}.txt`)
  const base=`https://github.com/electron/electron/releases/download/v${version}`
  const download=(url,file)=>execFileSync('curl',['-fL','--retry','2','--connect-timeout','20','-o',file,url],{stdio:'inherit'})
  if(!existsSync(hashes))download(`${base}/SHASUMS256.txt`,hashes)
  if(!existsSync(archive))download(`${base}/${name}`,archive)
  const entry=readFileSync(hashes,'utf8').split('\n').find(line=>line.trim().endsWith(` ${name}`)||line.trim().endsWith(` *${name}`))
  const expected=entry?.trim().split(/\s+/)[0]
  const actual=createHash('sha256').update(readFileSync(archive)).digest('hex')
  if(!expected||actual!==expected){rmSync(archive,{force:true});throw new Error('Electron checksum verification failed. Run ndi:prepare again to download a fresh archive.')}
  rmSync(runtime,{recursive:true,force:true});mkdirSync(runtime,{recursive:true})
  execFileSync('tar',['-xf',archive,'-C',runtime],{stdio:'inherit'})
  if(platform==='darwin')chmodSync(join(runtime,'Electron.app','Contents','MacOS','Electron'),0o755)
  writeFileSync(marker,identity)
  console.log(`[ndi] Installed offscreen runtime ${identity}`)
}else console.log(`[ndi] Offscreen runtime ${identity} is ready`)
if(process.argv.includes('--frontend')){
  const dist=join(project,'dist')
  if(!existsSync(join(dist,'index.html')))throw new Error('Generate the frontend before packaging NDI.')
  const target=join(root,'frontend')
  // nuxt generate leaves dist as a link to .output/public. Copying the link
  // itself made a link the bundler dropped, so releases shipped no NDI page.
  rmSync(target,{recursive:true,force:true});cpSync(realpathSync(dist),target,{recursive:true,dereference:true})
}
