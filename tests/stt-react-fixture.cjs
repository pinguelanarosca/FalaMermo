'use strict';
// Bundle with esbuild for the optional local React browser test. No provider access.
const React=require('react');
const {createRoot}=require('react-dom/client');
const {flushSync}=require('react-dom');
window.mountControlledReact=slot=>{
 const root=createRoot(slot);
 function Fixture(){
  const [value,setValue]=React.useState('');
  return React.createElement(React.Fragment,null,
   React.createElement('textarea',{value,onChange:event=>setValue(event.target.value)}),
   React.createElement('output',null,value));
 }
 flushSync(()=>root.render(React.createElement(Fixture)));
 return root;
};
