// Conservative subset of REP: reject any matching applicable disallow;
// do not attempt to override it with Allow, crawl-delay or redirects.
const product='globalholidaycalendar-intelligence';
export function robotsDecision(text,path){
  if(typeof text!=='string'||typeof path!=='string'||!path.startsWith('/')||text.length>128000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))return 'unsupported-policy';
  const groups=[];let agents=[],rules=[],seenRule=false;
  const flush=()=>{if(agents.length)groups.push({agents,rules});agents=[];rules=[];seenRule=false;};
  for(const raw of text.replace(/^\ufeff/,'').split(/\r?\n/)){
    const line=raw.split('#')[0].trim();if(!line)continue;
    const m=/^([a-z-]+)\s*:\s*(.*)$/i.exec(line);if(!m)return 'unsupported-policy';
    const key=m[1].toLowerCase(),value=m[2].trim();
    if(key==='user-agent'){
      if(seenRule)flush();
      if(value.length>128)return 'unsupported-policy';
      if(!/^[\w* -]+$/.test(value)){
        // Some legacy crawlers publish a multiword name with a dotted numeric
        // version (e.g. MS Search 6.0 Robot). Only accept this narrow syntax
        // for unrelated agents; never reinterpret a possibly applicable rule.
        const legacy=/^[A-Za-z][\w-]*(?: +[A-Za-z][\w-]*)* +\d+(?:\.\d+)+(?: +[A-Za-z][\w-]*)*$/;
        if(!legacy.test(value)||value.toLowerCase().split(/ +/).some(part=>product.includes(part)))return 'unsupported-policy';
      }
      agents.push(value.toLowerCase());
    }
    else if(['allow','disallow','crawl-delay','request-rate'].includes(key)){
      if(!agents.length)return 'unsupported-policy';seenRule=true;rules.push([key,value]);
    }else if(key!=='sitemap'&&key!=='host')return 'unsupported-policy';
  }
  flush();
  for(const group of groups){
    if(!group.agents.some(a=>a==='*'||product.includes(a)))continue;
    for(const [key,value] of group.rules){
      if(key==='crawl-delay'||key==='request-rate')return 'rate-restricted';
      if(key!=='disallow'||!value)continue;
      // No interpretation of percent-encoded rules or paths; fail closed.
      if(!value.startsWith('/')||value.includes('%')||path.includes('%')||value.length>1000||value.split('*').length>9)return 'unsupported-policy';
      const anchored=value.endsWith('$'),pattern=anchored?value.slice(0,-1):value;
      const re='^'+pattern.split('*').map(s=>s.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&')).join('.*')+(anchored?'$':'');
      if(new RegExp(re).test(path))return 'path-denied';
    }
  }
  return 'allowed';
}
export function robotsAllowed(text,path){return robotsDecision(text,path)==='allowed';}
