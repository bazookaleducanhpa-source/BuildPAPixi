import pack from '../Assets/PlayableStubs/Levels/PlaygroundLevels.txt?raw';

// Sand Bucket owns its level format. Studio only supplies the selected number.
export function readLevel(number) {
    const bytes = Uint8Array.from(atob(pack.trim().split(/\r?\n/)[number-1]), c=>c.charCodeAt(0));
    const data = new DataView(bytes.buffer);
    let offset = 20;
    const integer = () => {const v=data.getInt32(offset,true);offset+=4;return v;};
    const grid = [integer(),integer(),integer()];
    offset=44;
    const palette = Array.from({length:integer()},()=>Array.from(bytes.subarray(offset,(offset+=3)),v=>v.toString(16).padStart(2,'0')).join(''));
    const buckets=Array.from({length:integer()},()=>{
        const color=integer(),col=integer(),capacity=data.getFloat64(offset,true);
        offset+=8;return [color,col,capacity];
    });
    const size=integer(), runs=integer(), cells=new Array(size);
    let at=0;
    for(let i=0;i<runs;i++){
        const count=integer(), color=bytes[offset++];
        cells.fill(color,at,at+count);at+=count;
    }
    return {grid,palette,buckets,cells};
}
