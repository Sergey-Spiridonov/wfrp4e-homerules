// Foundry 14 / WFRP 4e control-flow and geometry tests, no live world.
const fs=require("fs"),vm=require("vm"),assert=require("assert"),path=require("path");
const hooks=new Map();
const Hooks={on(n,f){const a=hooks.get(n)||[];a.push(f);hooks.set(n,a);return f},once(n,f){return this.on(n,f)},off(n,f){hooks.set(n,(hooks.get(n)||[]).filter(x=>x!==f))}};
const fire=async(n,...args)=>{for(const f of [...(hooks.get(n)||[])])await f(...args)};
class Events {constructor(){this.events=new Map()} on(n,f){this.events.set(n,f)} off(n,f){if(this.events.get(n)===f)this.events.delete(n)} addEventListener(n,f){this.on(n,f)} removeEventListener(n,f){this.off(n,f)} }
class Element extends Events {constructor(){super();this.children=[];this.className=""}append(x){this.children.push(x)}querySelector(sel){return this.children.find(e=>'.'+e.className===sel)||null}}
const document=new Events();document.createElement=()=>new Element();
class Graphics {clear(){return this}lineStyle(){return this}beginFill(){return this}drawPolygon(p){this.points=p;return this}endFill(){return this}moveTo(){return this}lineTo(){return this}destroy(){this.destroyed=true}}
const values={burningHeadLine:true};const notes=[],created=[],effects=[];let plays=0,canCreate=true,failCreate=false;
const actor={uuid:"Actor.caster",isOwner:true};
const token={id:"caster",actor,center:{x:100,y:200},document:{uuid:"Scene.scene.Token.caster"}};
const target={id:"target",actor:{},isVisible:true,document:{testInsideRegion(){return true}}};
token.document.testInsideRegion=()=>true;
class Region {
 constructor(data,{parent}={}){Object.assign(this,structuredClone(data));this.parent=parent}
 getFlag(m,k){return this.flags?.[m]?.[k]}
 static canUserCreate(){return canCreate}
 static async create(data,{parent}){if(failCreate)throw Error('permission revoked');const r=new Region(data,{parent});r.id='r'+created.length;created.push(r);parent.regions.contents.push(r);return r}
}
const stage=new Events(),view=new Events();let layerRestored=0;
const scene={id:"scene",regions:{contents:[]}};
const game={release:{generation:14},settings:{get(m,k){return m==='wfrp4e'?{use5e:false}:values[k]},register(m,k,d){values[k]=d.default}},user:{id:"user",isGM:false,targets:new Set([{id:"old"}])},modules:new Map([["wfrp4e-homerules",{}],["sequencer",{active:true}],["JB2A_DnD5e",{active:true}]])};
const canvas={ready:true,scene,grid:{size:100,distance:2},stage,app:{view},activeLayer:{activate(){layerRestored++}},regions:{activate(){}},controls:{addChild(g){g.parent=this},removeChild(g){g.parent=null}},tokens:{placeables:[token,target],get(id){return this.placeables.find(t=>t.id===id)},setTargets(ids){game.user.targets=new Set(ids.map(id=>({id})))}}};
class Sequence {effect(){const calls={};effects.push(calls);const proxy=new Proxy({}, {get:(_,key)=>(...args)=>{calls[key]=args;return proxy}});return proxy}async play(){plays++}}
const ctx={Hooks,game,canvas,CONFIG:{Region:{documentClass:Region}},PIXI:{Graphics},Sequence,document,HTMLElement:Element,console:{error(){}},ui:{notifications:{info:m=>notes.push(m),warn:m=>notes.push(m),error:m=>notes.push(m)}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../scripts/burning-head.js'),'utf8'),ctx);
const event=(button=0)=>({button,stopPropagation(){},preventDefault(){}});
const message=(id='cast')=>({id,type:'test',isContentVisible:true,speaker:{scene:'scene',token:'caster'},system:{test:{actor,spell:{type:'spell',name:'Горящая голова',uuid:'Actor.caster.Item.spell',system:{}},context:{speaker:{scene:'scene',token:'caster'}},result:{castOutcome:'success',overcast:{usage:{range:{current:90}}}}}}});
(async()=>{
 await fire('init');await fire('ready');const api=game.modules.get('wfrp4e-homerules').api.burningHead;
 const m=message();assert.equal(api.context(m).range,90);
 const magic={id:'use',type:'magic',speaker:m.speaker,system:{test:m.system.test,sourceData:{test:'cast'},testData:{range:{value:110}}}};
 assert.equal(api.context(magic).range,110);assert.equal(api.context(magic).castId,'cast');
 for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/4]){
  const g=api.geometry({x:0,y:0},angle,4500,100/3);const back=api.fromRegion({shapes:[{type:'polygon',points:g.points}]});
  assert(Math.abs(Math.hypot(back.end.x,back.end.y)-4500)<1e-8);assert(Math.abs(back.width-100/3)<1e-8);assert.equal(back.start.x,0);assert.equal(back.start.y,0);
 }
 const failed=message();failed.system.test.result.castOutcome='failure';assert.equal(api.context(failed),null);
 const unrelated=message();unrelated.system.test.spell.name='Other spell';assert.equal(api.context(unrelated),null);
 const hidden=message();hidden.isContentVisible=false;assert.equal(api.context(hidden),null);
 actor.isOwner=false;assert.equal(api.context(m),null);actor.isOwner=true;
 const zero=message();zero.system.test.result.overcast.usage.range.current=0;assert.equal(api.context(zero),null);
 const oldScene=message();oldScene.system.test.context.speaker.scene='other';assert.equal(api.sourceToken(api.context(oldScene)),null);
 const ambiguous=message();ambiguous.system.test.context.speaker={};ambiguous.speaker={};canvas.tokens.placeables.push({...token,id:'duplicate'});assert.equal(api.sourceToken(api.context(ambiguous)),null);canvas.tokens.placeables.pop();
 const html=new Element();await fire('renderChatMessageHTML',m,html);await fire('renderChatMessage',m,html);assert.equal(html.children.length,1);assert.equal(html.children[0].children.length,2);
 const handler={item:m.system.test.spell,runMacro(){throw Error('old macro must not run')}};
 await fire('aa.preDataSanitize',handler,{macro:{enable:true,playWhen:'2'}});handler.runMacro();
 values.burningHeadLine=false;const untouched={item:m.system.test.spell,runMacro(){return 42}};await fire('aa.preDataSanitize',untouched,{macro:{enable:true,playWhen:'2'}});assert.equal(untouched.runMacro(),42);values.burningHeadLine=true;
 // Cancel restores targets and all listeners; no documents or animations.
 await api.place(m);assert.equal(stage.events.size,2);assert.deepEqual([...game.user.targets].map(t=>t.id),['target']);
 document.events.get('keydown')({...event(),key:'Escape'});
 assert.deepEqual([...game.user.targets].map(t=>t.id),['old']);assert.equal(stage.events.size,0);assert.equal(view.events.size,0);assert.equal(created.length,0);assert.equal(plays,0);
 canCreate=false;await api.place(m);assert.equal(stage.events.size,0);canCreate=true;
 // Real confirmation uses selected direction, not the targeted token.
 await api.place(m);const confirm=stage.events.get('pointerdown');await api.place(m);assert.equal(stage.events.get('pointerdown'),confirm);
 stage.events.get('pointermove')({...event(),getLocalPosition(){return {x:100,y:500}}});
 await confirm(event());assert.equal(created.length,1);assert.equal(plays,1);assert.equal(effects.length,2);
 assert.equal(effects[0].atLocation[0].x,100);assert(Math.abs(effects[0].moveTowards[0].y-4700)<1e-8);
 assert.equal(created[0].flags.wfrp4e,undefined);assert.equal(stage.events.size,0);
 // Duplicate cast/use cards share a region; replay remains at original location.
 await api.place(magic);assert.equal(stage.events.size,0);token.center={x:800,y:900};await api.animate(created[0]);assert.equal(effects[2].atLocation[0].x,100);
 // Movement during preview invalidates it; no stale geometry is committed.
 await api.place(message('move'));token.center.x+=10;await stage.events.get('pointerdown')(event());assert.equal(created.length,1);
 // Creation failure restores targets. Scene teardown leaves no listeners.
 game.user.targets=new Set([{id:'old'}]);await api.place(message('error'));failCreate=true;await stage.events.get('pointerdown')(event());failCreate=false;assert.deepEqual([...game.user.targets].map(t=>t.id),['old']);
 await api.place(message('teardown'));await fire('canvasTearDown');assert.equal(stage.events.size,0);assert.equal(document.events.size,0);
 // No Sequencer: line remains usable, playback degrades without document mutations.
 game.modules.get('sequencer').active=false;await api.animate(created[0]);assert.equal(plays,2);assert.equal(created.length,1);
 console.log('PASS burning-head: geometry, cast/use cards, permissions, AA deferral, cancel/cleanup, targeting, deduplication, source movement, creation failure, replay, optional dependencies');
})().catch(error=>{console.error(error);process.exitCode=1});
