/* Product preferences and legacy fallbacks share one source. Durations are milliseconds. */
const sharedAudiovisualTiming=Object.freeze({introDuration:500,colorDuration:500});
const audiovisualPreferences=Object.freeze({
  fps:30,
  newProject:Object.freeze({...sharedAudiovisualTiming,introEnabled:true,finalHold:2000}),
  legacy:Object.freeze({...sharedAudiovisualTiming,introEnabled:false,finalHold:0}),
});
globalThis.StudioAudiovisualDefaults=audiovisualPreferences;
if(typeof module!=='undefined')module.exports=audiovisualPreferences;
