import {useEffect,useRef,useState} from "react";
import {api,type Snapshot} from "../api";
import {AppearanceControl,type Appearance} from "../components/Appearance";
import {PageHeading,Panel} from "../components/System";
import {Button} from "../vendor/Button";
import {Json} from "../renderers";
import {AgentSettings} from "../AgentSettings";

type Props={snapshot:Snapshot|null;token:string;theme:{mode:Appearance;change:(m:Appearance)=>void};refresh:()=>Promise<void>;
  disconnect:()=>void;runtimeName:(id:string)=>string;action:(path:string,data:unknown)=>Promise<unknown>};
const routingModes=["auto","local-only","codex-chatgpt","claude-subscription","glm-coding-plan","dsh-local"];
function permission(){return "Notification" in window?Notification.permission:"unavailable";}
export function SettingsView({snapshot:s,token,theme,refresh,disconnect,runtimeName,action}:Props){
  const [browser,setBrowser]=useState(permission),[saving,setSaving]=useState(false),[alertStatus,setAlertStatus]=useState("");
  const lock=useRef(false);
  useEffect(()=>{const onFocus=()=>setBrowser(permission());window.addEventListener("focus",onFocus);return ()=>window.removeEventListener("focus",onFocus);},[]);
  const enabled=!!s?.settings.notifications;
  async function toggle(deviceOnly=false){
    if(!s||lock.current||(!enabled&&browser==="unavailable"))return;lock.current=true;setSaving(true);setAlertStatus("");
    try{
      if(enabled&&!deviceOnly){if(await action("/api/settings",{notifications:false}))setAlertStatus("Workspace browser alerts disabled.");return;}
      const answer=Notification.permission==="granted"?"granted":await Notification.requestPermission();setBrowser(answer);
      if(answer!=="granted"){setAlertStatus(answer==="denied"?"Notifications are blocked by this browser. Change site permissions to enable alerts.":"No browser permission was granted; workspace preferences were not changed.");return;}
      if(s.settings.notifications||await action("/api/settings",{notifications:true}))setAlertStatus("Workspace browser alerts enabled.");
    }catch{setAlertStatus("Browser alerts are unavailable here. Your workspace preference was not changed.");}
    finally{lock.current=false;setSaving(false);}
  }
  return <><PageHeading label="Preferences" title="Settings" description="Make this workspace yours. Provider access and delivery permissions stay explicit."/>
    <Panel icon="sun" title="Display" description="Choose how Syntropic looks on this device."><AppearanceControl mode={theme.mode} change={theme.change}/></Panel>
    <Panel icon="settings" title="Workspace preferences" description="Changes here save immediately.">
      <label className="setting-line"><strong>Default Ask routing</strong><select disabled={!s} value={s?.settings.routing||"auto"} onChange={e=>void action("/api/settings",{routing:e.target.value})}>
        {routingModes.map(m=><option value={m} key={m}>{runtimeName(m)}</option>)}</select></label>
      <label className="setting-line"><span>Review verified changes before completion</span><input type="checkbox" disabled={!s} checked={!!s?.settings.review_before_done}
        onChange={e=>void action("/api/settings",{review_before_done:e.target.checked})}/></label>
      <div className="setting-line"><div><strong>Browser alerts</strong><small>Workspace-wide preference; each browser must also allow notifications.</small></div>
        <Button variant="outline" disabled={!s||saving||(!enabled&&browser==="unavailable")} onClick={()=>void toggle()}>{enabled?"Disable browser alerts":"Enable browser alerts"}</Button></div>
      {s&&enabled&&browser!=="granted"&&browser!=="unavailable"&&<Button variant="outline" disabled={saving} onClick={()=>void toggle(true)}>Allow on this browser</Button>}
      {s&&<small>Workspace alerts {s.settings.notifications?"on":"off"} · this browser: {browser}</small>}
      {alertStatus&&<p role="status" className="subtle">{alertStatus}</p>}
    </Panel>
    <details className="card settings-advanced"><summary>Providers, agents, and delivery</summary>
      {s?<AgentSettings value={s.settings.orchestration} inventory={s.registry.providers||[]} runtimes={s.registry.runtimes||[]} repositories={s.resources.repositories||[]}
        save={orchestration=>action("/api/settings",{orchestration})} refreshModels={async()=>{await api(token,"/api/models?refresh=1");await refresh();}}/>:<p role="status">Loading configuration…</p>}</details>
    <details className="card"><summary>Remote setup and configuration</summary><p>Private remote setup: <code>python3 ops.py remote</code>. Requires Tailscale Serve and token authentication.</p>
      <Json value={s?.settings} label="Current settings"/></details><Button variant="outline" onClick={disconnect}>Sign out</Button></>;
}

