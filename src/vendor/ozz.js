/* Original ozz-animation runtime (guillaumeblanc/ozz-animation), compiled to WebAssembly.
   ozz.wasm is fetched next to this file. Usage:
     const ozz = await Ozz.load(wasmBytesOrUrl);
     ozz.loadSkeleton(uint8); const id = ozz.loadAnimation(uint8);
     ozz.evaluate([{id, ratio, weight}, ...]) -> {locals: Float32Array(joints*10), models: Float32Array(joints*16)} */
(function(root){
  async function load(src){
    const bytes = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : src;
    let mem = null;
    const wasi = {
      fd_close(){return 0}, environ_get(){return 0}, environ_sizes_get(a,b){const v=new DataView(mem.buffer);v.setUint32(a,0,true);v.setUint32(b,0,true);return 0},
      fd_fdstat_get(){return 8}, fd_read(){return 8}, fd_seek(){return 8}, fd_write(fd,iov,n,out){const v=new DataView(mem.buffer);let t=0;for(let i=0;i<n;i++)t+=v.getUint32(iov+i*8+4,true);v.setUint32(out,t,true);return 0},
      proc_exit(c){throw new Error('ozz exit '+c)}
    };
    const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: wasi });
    const x = instance.exports; mem = x.memory; x._initialize();
    const dec = new TextDecoder();
    const put = u8 => { const p = x.ozz_malloc(u8.length); new Uint8Array(mem.buffer, p, u8.length).set(u8); return p };
    let nj = 0, outL = 0, outM = 0, inI = 0, inR = 0, inW = 0;
    return {
      loadSkeleton(u8){const p=put(u8);nj=x.ozz_load_skeleton(p,u8.length);x.ozz_free(p);if(nj<0)throw new Error('bad skeleton');
        outL=x.ozz_malloc(nj*40);outM=x.ozz_malloc(nj*64);inI=x.ozz_malloc(24);inR=x.ozz_malloc(24);inW=x.ozz_malloc(24);
        this.jointCount=nj;this.names=[];this.parents=[];
        for(let i=0;i<nj;i++){const p0=x.ozz_joint_name(i),m=new Uint8Array(mem.buffer,p0);let e=0;while(m[e])e++;this.names.push(dec.decode(m.subarray(0,e)));this.parents.push(x.ozz_joint_parent(i))}
        return nj},
      loadAnimation(u8){const p=put(u8);const id=x.ozz_load_animation(p,u8.length);x.ozz_free(p);if(id<0)throw new Error('bad animation');return id},
      duration(id){return x.ozz_duration(id)},
      evaluate(layers,wantModels){
        const n=Math.min(layers.length,6);
        new Int32Array(mem.buffer,inI,n).set(layers.map(l=>l.id));
        new Float32Array(mem.buffer,inR,n).set(layers.map(l=>l.ratio));
        new Float32Array(mem.buffer,inW,n).set(layers.map(l=>l.weight));
        if(!x.ozz_evaluate(n,inI,inR,inW,outL,wantModels?outM:0))return null;
        return {locals:new Float32Array(mem.buffer,outL,nj*10),models:wantModels?new Float32Array(mem.buffer,outM,nj*16):null};
      }
    };
  }
  root.Ozz = { load };
})(typeof window !== 'undefined' ? window : globalThis);
