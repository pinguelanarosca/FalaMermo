// Carrega no VM exatamente a fonte compartilhada importada pelo service worker ESM.
const fs=require('node:fs'),path=require('node:path');
module.exports=function readBackground(file){
 const source=fs.readFileSync(file,'utf8').replace(
  "import { startDevelopmentTrace } from './diagnostics-trace-background.js';",
  'const startDevelopmentTrace = () => ({observe(){}});',
 );

 return ['diagnostics-runtime.js','diagnostics-background.js','tts-config.js','tts-adaptive.js','live-config.js','lens-live.js','selection-interpretation.js','page-interpretation.js','popup-shortcuts.js','live-tts-diagnostics.js','live-stt-diagnostics.js','task-archive.js','stt-realtime.js','global-jobs.js','stt-scheduler.js'].map(name=>fs.readFileSync(path.join(path.dirname(file),name),'utf8')).join('\n')+'\n'+source.replace(/^import '\.\/(?:diagnostics-(?:runtime|background)|tts-(?:config|adaptive)|live-(?:config|tts-diagnostics|stt-diagnostics)|lens-live|selection-interpretation|page-interpretation|popup-shortcuts|task-archive|stt-realtime|global-jobs|stt-scheduler)\.js';\n/gm,'');
};
