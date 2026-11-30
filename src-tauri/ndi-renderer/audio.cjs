const {ipcRenderer} = require('electron');
window.addEventListener('DOMContentLoaded', async () => {
  try {
    // Tab capture includes cross-origin iframe audio (YouTube/Vimeo), without
    // recording microphone or system audio. The host grants only this source.
    const id=await ipcRenderer.invoke('audio-source');
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:id}},video:false,
    });
    stream.getVideoTracks().forEach(track => track.stop());
    if (!stream.getAudioTracks().length) throw new Error('The renderer tab did not provide an audio track');
    const context = new AudioContext({sampleRate:48000});
    const module = `class PCM extends AudioWorkletProcessor {
      constructor(){super();this.blocks=[];this.count=0;this.channels=2;}
      process(inputs){ const input=inputs[0];if(!input?.length)return true;
        const n=input[0].length;this.blocks.push([input[0].slice(),(input[1]||input[0]).slice()]);this.count+=n;
        if(this.count>=1024){const data=new Float32Array(this.count*2);let offset=0;
          for(const block of this.blocks){data.set(block[0],offset);data.set(block[1],this.count+offset);offset+=block[0].length;}
          this.port.postMessage({samples:this.count,data:data.buffer},[data.buffer]);this.blocks=[];this.count=0;}
        return true;}}
      registerProcessor('pcm',PCM);`;
    const url=URL.createObjectURL(new Blob([module],{type:'text/javascript'}));
    await context.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    const node=new AudioWorkletNode(context,'pcm');
    node.port.onmessage=({data}) => ipcRenderer.send('audio',{channels:2,samples:data.samples,sampleRate:context.sampleRate},data.data);
    const silence=context.createGain();silence.gain.value=0;
    context.createMediaStreamSource(stream).connect(node).connect(silence).connect(context.destination);
    await context.resume();
  } catch(error) { ipcRenderer.send('audio-error',String(error.message)); }
});
