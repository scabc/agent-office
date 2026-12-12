import { app, BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let child, win, target, quitting=false;
if(!app.requestSingleInstanceLock()){app.quit();}
else{
 app.on('second-instance',()=>{if(win){win.show();win.focus();}});
 app.whenReady().then(()=>{
  const entry=fileURLToPath(new URL('./server.mjs',import.meta.url));
  child=spawn(process.execPath,[entry,...(process.argv.includes('--demo')?['--demo']:[])],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:['ignore','pipe','inherit'],windowsHide:true});
  let output='';
  const timeout=setTimeout(()=>{if(!target)app.quit();},9000);
  child.once('error',()=>app.quit());
  child.on('exit',()=>{if(!quitting)app.quit();});
  child.stdout.on('data',data=>{
   output=(output+data.toString()).slice(-1024);
   const url=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!url||target)return;
   target=url;clearTimeout(timeout);
   win=new BrowserWindow({width:1260,height:900,minWidth:560,minHeight:570,title:'Agent Office V2',backgroundColor:'#f5f4ee',show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});
   win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
   win.webContents.on('will-navigate',(ev,next)=>{if(new URL(next).origin!==target)ev.preventDefault();});
   win.webContents.session.setPermissionRequestHandler((_web,_permission,done)=>done(false));
   win.once('ready-to-show',()=>win.show());
   win.loadURL(target).catch(()=>app.quit());
  });
 });
 app.on('window-all-closed',()=>app.quit());
 app.on('before-quit',()=>{quitting=true;child?.kill();});
}
