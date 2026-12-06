/* A frame-registered menu mascot. Requires a 16-column, 8-row PNG atlas. */
(() => {
  'use strict';

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const mix = (a, b, fraction) => a + (b - a) * fraction;
  const STRIDE = 128;
  const TWO_HAND_SPAN = 73; // Cell pixels between the curled hands in the opening pose.
  const label = {
    hang: 'Hanging', 'drop-land': 'Falling & landing', walk: 'Walking', wait: 'Waiting',
    climb: 'Climbing', 'pull-up': 'Pulling up', crawl: 'Crawling', 'lower-to-hang': 'Lowering'
  };

  class WeatherGirlMotionPlayer {
    constructor({stage, menu, atlas, data, toggle, onChange, size = 142}) {
      if (!stage || !menu || !atlas || !data?.actions) throw new Error('Provide a stage, menu, atlas URL and motion metadata.');
      this.stage = stage;
      this.menu = menu;
      this.data = data;
      this.toggle = toggle;
      this.onChange = onChange;
      this.maxSize = size;
      this.elapsed = 0;
      this.lap = 0;
      this.running = false;
      this.raf = null;
      this.lastTime = null;
      this.currentAction = '';
      this.sprite = document.createElement('span');
      this.sprite.className = 'wg-motion-sprite';
      this.sprite.setAttribute('aria-hidden','true');
      Object.assign(this.sprite.style, {
        position:'absolute', top:'0', left:'0', pointerEvents:'none', userSelect:'none',
        zIndex:3, backgroundSize:'1600% 800%', backgroundRepeat:'no-repeat',
        backgroundImage:'url('+JSON.stringify(atlas)+')', willChange:'transform'
      });
      if (getComputedStyle(stage).position === 'static') stage.style.position = 'relative';
      stage.append(this.sprite);
      this.pref = matchMedia('(prefers-reduced-motion: reduce)');
      this.applyPreference = () => this.pref.matches ? this.pause() : this.play();
      this.onToggle = () => this.running ? this.pause() : this.play();
      this.onVisibility = () => {
        this.lastTime = null;
        if (document.hidden && this.raf !== null) { cancelAnimationFrame(this.raf); this.raf = null; }
        else this.schedule();
      };
      this.frame = this.frame.bind(this);
      this.resize = () => this.measure();
      this.pref.addEventListener('change',this.applyPreference);
      this.toggle?.addEventListener('click',this.onToggle);
      window.addEventListener('resize',this.resize);
      document.addEventListener('visibilitychange',this.onVisibility);
      this.resizeObserver = new ResizeObserver(this.resize);
      this.resizeObserver.observe(stage);
      this.resizeObserver.observe(menu);
      this.measure();
      this.applyPreference();
    }

    // Preserve the current action and progress when a responsive menu moves.
    measure() {
      const stageRect = this.stage.getBoundingClientRect(), rail = this.menu.getBoundingClientRect();
      if (!stageRect.width || !stageRect.height || !rail.width) return;
      const old = this.route && this.locate(this.elapsed);
      const left = rail.left - stageRect.left - this.stage.clientLeft;
      const top = rail.top - stageRect.top - this.stage.clientTop;
      const right = left + rail.width;
      const width = this.stage.clientWidth, height = this.stage.clientHeight;
      const size = clamp(Math.min(this.maxSize, width * .269, top * 1.12, height * .37),48,this.maxSize);
      const s = size / 320;
      const floor = height - (Number(this.stage.dataset.floorInset) || 12);
      const hangX = right-(TWO_HAND_SPAN+8)*s;
      const apex = {x:hangX, y:top};
      const base = Math.max(size * .24, left - size*.17);
      const halfStride=STRIDE*s/2;
      const available=Math.max(0,width-size*.25-hangX);
      const outerTurn = hangX+Math.floor(available/halfStride)*halfStride;
      const crawlFrom = left + size*.25;
      const crawlTo = right - size*.28;
      const idealStop=mix(outerTurn, base, this.lap % 2 ? .61 : .42);
      const shortStop=Math.max(base,outerTurn-Math.round((outerTurn-idealStop)/halfStride)*halfStride);
      const walkSpeed=(STRIDE*s)/.90;
      this.geo = {width,height,size,s,floor,top,left,right,hangX,apex,base,outerTurn,crawlFrom,crawlTo,shortStop};
      this.sprite.style.width = this.sprite.style.height = size+'px';
      // Vary the length and location of pauses across laps while preserving gait.
      this.route = [
        {id:'hang', action:'hang', duration:3.9},
        {id:'drop', action:'drop-land', duration:1.02},
        {id:'walk-out', action:'walk', duration:Math.max(.05,(outerTurn-hangX)/walkSpeed)},
        {id:'wait-turn', action:'wait', duration:this.lap%2 ? 1.45 : 2.45},
        {id:'walk-back', action:'walk', duration:Math.max(.05,(outerTurn-shortStop)/walkSpeed)},
        {id:'wait-mid', action:'wait', duration:this.lap%2 ? 1.9 : 0},
        {id:'walk-wall', action:'walk', duration:Math.max(.05,(shortStop-base)/walkSpeed)},
        {id:'climb', action:'climb', duration:Math.max(1.3,(floor-top)/(size*.54))},
        {id:'pull-up', action:'pull-up', duration:1.05},
        {id:'crawl', action:'crawl', duration:Math.max(1.1,(crawlTo-crawlFrom)/(size*.46))},
        {id:'lower', action:'lower-to-hang', duration:1.1}
      ];
      this.total = this.route.reduce((sum,p)=>sum+p.duration,0);
      if (old) {
        let t=0;
        for (const part of this.route) {
          if (part.id===old.part.id) { this.elapsed=t+old.p*part.duration; break; }
          t+=part.duration;
        }
      }
      this.draw();
    }

    locate(time) {
      let remaining = clamp(time,0,this.total - .000001);
      for (const part of this.route) {
        if (remaining < part.duration) return {part,t:remaining,p:remaining/part.duration};
        remaining-=part.duration;
      }
      return {part:this.route[0],t:0,p:0};
    }

    // For custom renderers and integration tests. The time is seconds into the current lap.
    sample(seconds) {
      if (!this.route) return null;
      const {part,t,p} = this.locate(seconds);
      const g=this.geo,s=g.s;
      const ease=(u)=>u*u*(3-2*u);
      const action=part.action, frames=this.data.actions[action].frames;
      const cycle=(period)=>Math.floor((t/period%1)*16);
      const once=()=>Math.min(15,Math.floor(p*16));
      let column, x, y, mirrored=false;
      const offset=(point,worldX,worldY,flip=false) => {
        x=worldX-(flip?320-point[0]:point[0])*s;
        y=worldY-point[1]*s;
      };
      if (action==='hang') {
        // A small two-hand sway, the visible release, then a sustained one-hand dangle.
        if(t<1.52) column=[0,1,2,3,4,3,2,1][Math.floor(t/.19)%8];
        else if(t<2.62) column=clamp(4+Math.floor((t-1.52)/1.10*11),4,14);
        else column=[14,15,14,13,14,15][Math.floor((t-2.62)/.25)%6];
        offset(frames[column].contact,g.hangX,g.top);
      } else if (action==='drop-land') {
        const release=frames[0];
        const startX=g.hangX+(release.feet[0]-release.contact[0])*s;
        const startY=g.top+(release.feet[1]-release.contact[1])*s;
        const impact=.51;
        const u=clamp(t/impact,0,1);
        column=t<impact?Math.min(7,Math.floor(u*8)):Math.min(15,8+Math.floor((t-impact)/(part.duration-impact)*8));
        offset(frames[column].feet,mix(startX,g.hangX,ease(u)),mix(startY,g.floor,u*u));
      } else if (action==='walk' || action==='wait') {
        column=cycle(2.35);
        // Each half-stride moves the planted boot back 64 atlas pixels. Advance the
        // artwork by distance so a planted foot holds its world position on a menu.
        const gaitColumn=distance=>Math.floor((distance/(STRIDE*s)%1)*16);
        if (part.id==='walk-out') {
          const center=mix(g.hangX,g.outerTurn,p);
          column=gaitColumn(center-g.hangX);
          offset([160,frames[column].feet[1]],center,g.floor);
        }
        if (part.id==='wait-turn') offset(frames[column].feet,g.outerTurn,g.floor);
        if (part.id==='walk-back' || part.id==='walk-wall') {
          mirrored=true;
          const from=part.id==='walk-back'?g.outerTurn:g.shortStop;
          const to=part.id==='walk-back'?g.shortStop:g.base;
          const center=mix(from,to,p);
          const prior=part.id==='walk-wall' && this.lap%2===0 ? g.outerTurn-g.shortStop : 0;
          column=gaitColumn(prior+from-center);
          offset([160,frames[column].feet[1]],center,g.floor,true);
        }
        if (part.id==='wait-mid') { mirrored=true;offset(frames[column].feet,g.shortStop,g.floor,true); }
      } else if (action==='climb') {
        column=cycle(1.18);
        const first=frames[0];
        const startY=g.floor-(first.feet[1]-first.contact[1])*s;
        offset(frames[column].contact,g.left,mix(startY,g.top,p));
      } else if (action==='pull-up') {
        column=once();
        const last=frames[15];
        const finalHandX=g.crawlFrom-(last.feet[0]-last.contact[0])*s;
        offset(frames[column].contact,mix(g.left,finalHandX,ease(p)),g.top);
      } else if (action==='crawl') {
        column=cycle(1.24);
        offset(frames[column].feet,mix(g.crawlFrom,g.crawlTo,p),g.top);
      } else {
        column=once();
        const first=frames[0];
        const firstHandX=g.crawlTo-(first.feet[0]-first.contact[0])*s;
        // The leading hand of this side-view drawing becomes the far hand in the frontal hang.
        offset(frames[column].contact,mix(firstHandX,g.hangX+TWO_HAND_SPAN*s,ease(p)),g.top);
      }
      return {action,row:this.data.actions[action].row,column,x,y,mirrored,part:part.id,stageProgress:p};
    }

    draw() {
      const f=this.sample(this.elapsed);
      if (!f) return;
      this.sprite.style.backgroundPosition=(f.column*100/15)+'% '+(f.row*100/7)+'%';
      this.sprite.style.transform='translate3d('+f.x.toFixed(3)+'px,'+f.y.toFixed(3)+'px,0) scaleX('+(f.mirrored?-1:1)+')';
      this.sprite.dataset.action=f.action;
      this.sprite.dataset.frame=String(f.column);
      this.sprite.dataset.phase=f.part;
      if (f.action!==this.currentAction) {
        this.currentAction=f.action;
        this.onChange?.(f.action,label[f.action]);
      }
    }

    cue(action) {
      if (!this.route) return;
      let start=0;
      const scene=action==='story'?'hang':action;
      for(const part of this.route) {
        if (part.action===scene && part.duration>0) {
          this.elapsed=start+.000001;
          this.lastTime=null;
          this.draw();
          return;
        }
        start+=part.duration;
      }
    }

    schedule() {
      if (this.running && !document.hidden && this.raf===null) this.raf=requestAnimationFrame(this.frame);
    }
    frame(time) {
      this.raf=null;
      if(!this.running || document.hidden) return;
      if(this.lastTime!==null) this.elapsed+=Math.min(.10,(time-this.lastTime)/1000);
      this.lastTime=time;
      if(this.total && this.elapsed>=this.total) {
        this.elapsed=0;this.lap++;this.route=null;this.measure();
      }
      this.draw();this.schedule();
    }
    play() {
      this.running=true;this.lastTime=null;
      if(this.toggle) {this.toggle.textContent='Pause';this.toggle.setAttribute('aria-pressed','true');this.toggle.setAttribute('aria-label','Pause animation');}
      this.schedule();
    }
    pause() {
      this.running=false;this.lastTime=null;
      if(this.raf!==null) cancelAnimationFrame(this.raf);
      this.raf=null;
      if(this.toggle) {this.toggle.textContent='Play';this.toggle.setAttribute('aria-pressed','false');this.toggle.setAttribute('aria-label','Play animation');}
    }
    destroy() {
      this.pause();this.resizeObserver.disconnect();
      this.pref.removeEventListener('change',this.applyPreference);
      this.toggle?.removeEventListener('click',this.onToggle);
      window.removeEventListener('resize',this.resize);
      document.removeEventListener('visibilitychange',this.onVisibility);
      this.sprite.remove();
    }
  }
  window.WeatherGirlMotionPlayer=WeatherGirlMotionPlayer;
})();
