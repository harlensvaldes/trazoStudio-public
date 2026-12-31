'use strict';
// Private MP4 transport only: lossless RGBA-equivalent, not canonical PNG bytes.
// Every digest remains the SHA-256 of the bytes actually returned by the worker.
const VIDEO_FAST_PNG='video-fast-png-v1';
function validateEncoding(encoding){
  if(encoding!==undefined&&encoding!==VIDEO_FAST_PNG)throw Object.assign(Error('Unsupported private frame encoding.'),{code:'INVALID_INPUT'});
  return encoding;
}
function encodeFinal(canvas,encoding){
  validateEncoding(encoding);
  return encoding===VIDEO_FAST_PNG?canvas.toBuffer('image/png',{compressionLevel:1,filters:0x10}):canvas.toBuffer('image/png');
}
module.exports={VIDEO_FAST_PNG,validateEncoding,encodeFinal};
