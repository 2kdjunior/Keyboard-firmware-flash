// Colours and shapes come from the page's own variables, so a new look there
// changes this too. Plain class names, all starting with akb-.
export const CSS = `
#addkb:empty { display:none; }
.akb { display:block; }
.akb-steps { list-style:none; display:grid; grid-template-columns:repeat(4, 1fr); gap:10px; margin:0 0 24px; padding:0; }
.akb-steps li { border-top:3px solid var(--line); border-radius:2px; padding-top:9px; font-size:13px; font-weight:500; color:var(--faint); transition:border-color .2s, color .2s; }
.akb-steps li.akb-past { border-color:var(--accent-line); color:var(--dim); }
.akb-steps li.akb-now { border-color:var(--accent); color:var(--text); }
.akb-main { display:grid; grid-template-columns:minmax(0, 1fr); gap:16px; }
.akb-pair { display:grid; grid-template-columns:minmax(0, 1fr) 280px; gap:36px; align-items:center; }
.akb-mid { text-align:center; padding:clamp(8px, calc((100vh - 640px) * .22), 140px) 0 4px; }
.akb-mid .akb-kb { width:320px; margin:4px auto 26px; }
.akb .akb-mid p { margin-left:auto; margin-right:auto; }
.akb-mid .akb-wait { justify-content:center; }
.akb-mid .akb-do { justify-content:center; }
.akb h2 { font-size:22px; line-height:1.25; letter-spacing:-.015em; margin:0 0 6px; }
.akb h2:focus { outline:none; }
.akb p { margin:0; max-width:62ch; color:var(--dim); font-size:14px; line-height:1.55; }
.akb p b { color:var(--text); }
.akb-kb { position:relative; width:100%; }
.akb-kb i { position:absolute; padding:1.5px; font-style:normal; }
.akb-kb i b { display:flex; align-items:center; justify-content:center; width:100%; height:100%; border-radius:4px; background:var(--s3); box-shadow:inset 0 0 0 1px var(--line-2); font-size:11px; font-weight:500; color:var(--dim); overflow:hidden; white-space:nowrap; transition:background-color .15s, color .15s, box-shadow .15s; }
.akb-kb-labels { max-width:min(760px, calc((100vh - 360px) * var(--r))); }   /* a low window: the picture and the count stay in view */
.akb-kb i.akb-hit b { background:var(--ok-soft); color:var(--ok); box-shadow:inset 0 0 0 1px var(--ok-line); }
.akb-kb.akb-lit i b { background:var(--accent-soft); box-shadow:inset 0 0 0 1px var(--accent-line); }
.akb-way { border-top:1px solid var(--line); padding:16px 0 0; }
.akb-way h3 { margin:0 0 3px; font-size:15px; }
.akb-way p + p, .akb-way .akb-tags + p { margin-top:10px; }
.akb-tags { display:flex; flex-wrap:wrap; gap:6px 8px; margin:12px 0 0; padding:0; list-style:none; }
.akb-tag { font-size:12.5px; line-height:1.4; color:var(--dim); border:1px solid var(--line-2); border-radius:999px; padding:2px 10px; }
.akb-tag.akb-warn { color:var(--warn); border-color:var(--warn-line); background:var(--warn-soft); }
.akb-tag.akb-ok { color:var(--ok); border-color:var(--ok-line); background:var(--ok-soft); }
.akb-who { margin-bottom:-10px !important; font-size:13px !important; color:var(--faint) !important; }
.akb-small { font-size:13px !important; color:var(--faint) !important; }
.akb-do { display:flex; flex-wrap:wrap; gap:8px 12px; align-items:center; margin-top:8px; }
.akb-do .akb-go { padding:11px 22px; font-size:15px; border-radius:10px; }
.akb-list { display:grid; gap:8px; }
.akb-list button { justify-content:space-between; text-align:left; padding:12px 16px; width:100%; }
.akb-list small { color:var(--dim); font-size:12.5px; font-weight:400; }
.akb-say { border:1px solid var(--line); background:var(--s2); border-radius:10px; padding:10px 14px; font-size:13.5px; color:var(--dim); }
.akb-two { border:1px solid var(--warn-line); background:var(--warn-soft); border-radius:10px; padding:10px 14px; color:var(--text) !important; }
.akb-say:empty { display:none; }
.akb-say.akb-bad { border-color:var(--bad-line); background:var(--bad-soft); color:var(--text); }
.akb-say.akb-good { border-color:var(--ok-line); background:var(--ok-soft); color:var(--ok); }
.akb-bar { height:8px; border-radius:99px; background:var(--bg); border:1px solid var(--line); overflow:hidden; }
.akb-bar i { display:block; height:100%; width:100%; background:var(--accent); transform:scaleX(0); transform-origin:left; transition:transform .3s var(--ease-out); }
.akb-num { margin:0; padding:0 0 0 20px; color:var(--dim); font-size:14px; line-height:1.6; }
.akb-tick { display:flex; gap:10px; align-items:flex-start; font-size:14px; line-height:1.45; }
.akb-tick input { margin-top:2px; }
.akb-fold { border-top:1px solid var(--line); margin-top:22px; padding-top:14px; }
.akb-fold > .akb-foldin { margin-top:12px; display:grid; gap:10px; }
.akb-alt { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:4px 16px; align-items:center; padding:12px 0; border-bottom:1px solid var(--line); }
.akb-alt:last-child { border-bottom:0; padding-bottom:0; }
.akb-alt b { font-size:14px; } .akb-alt p { font-size:13px; }
.akb-alt > :only-child { grid-column:1 / -1; }
.akb-box:empty, .akb-flash:empty, .akb-flash:has(> .hidden:only-child) { display:none; }
/* The status bar sits over the top of the page. Tab must not park a finder control under it. */
body:has(#status:not(.gone):not(:empty)) #addkb :is(#finderbox, #lightbox) :is(button, select, input, summary, a[href]) { scroll-margin-top:44px; }
.akb-box > * { margin-bottom:0; }
.akb-rec select { width:auto; min-width:260px; max-width:100%; }
.akb-wait { display:inline-flex; align-items:center; gap:9px; color:var(--dim); font-size:13.5px; }
.akb-wait::before { content:""; width:8px; height:8px; border-radius:50%; background:var(--accent); animation:akb-pulse 1.8s var(--ease-out) infinite; }
@keyframes akb-pulse { 50% { opacity:.3; } }
@media (max-width:860px) { .akb-pair { grid-template-columns:minmax(0, 1fr); gap:20px; } .akb-pair .akb-kb { max-width:300px; } }
@media (prefers-reduced-motion:reduce) { .akb-wait::before { animation:none; } }
`;
