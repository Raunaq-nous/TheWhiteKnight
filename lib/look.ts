/** Two looks for one app. Every page, word of data and feature is shared: a look only changes pictures, a few phrases and app/looks/*.css. */
export type Look = "climb" | "chess";
export const LOOKS: { id: Look; name: string; about: string }[] = [
  { id: "climb", name: "Climbing", about: "A wall to climb. Each job is a hold." },
  { id: "chess", name: "Chess", about: "A board to play. Each job is a piece." },
];

export const LOOK_KEY = "careeros-look";
/** Runs before the first paint. A link with ?look=chess or ?look=climb chooses for a new person, and never overrides their own choice. */
export const lookScript = `(function(){var d=document.documentElement;try{var l=localStorage.getItem('${LOOK_KEY}');if(!l){l=new URLSearchParams(location.search).get('look');if(l==='chess'||l==='climb')localStorage.setItem('${LOOK_KEY}',l);}d.dataset.look=l==='chess'?'chess':'climb';}catch(e){d.dataset.look='climb';}})();`;
