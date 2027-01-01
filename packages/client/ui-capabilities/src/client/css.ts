/** Shared scoped stylesheet for the capabilities tabs — rides the host's
 * --dsw-* tokens (same design language as the plugin-inventory and install
 * tabs) so light and dark themes both stay correct. Prefix: dpc-. */

export const CSS = `
/* Fill the settings options column so only the inner list scrolls. */
.dpc-shell{display:flex;flex-direction:column;gap:12px;width:100%;max-width:760px;height:100%;max-height:100%;min-height:0;overflow:hidden;box-sizing:border-box;padding-top:4px;color:var(--dsw-alias-label-primary)}
.dpc-shellTop{display:flex;flex-direction:column;gap:12px;flex:none;position:sticky;top:0;z-index:2;background:var(--dsw-alias-bg-layer-2);padding-bottom:2px}
.dpc-heading{margin:0;font-size:18px;line-height:26px;font-weight:600}
/* Top-level section's internal tabs — same underline-tab look as the host's
   Plugins section so the promoted placement still reads as one family. */
.dpc-tabs{display:flex;align-items:flex-end;gap:22px;border-bottom:1px solid var(--dsw-alias-border-l2);margin-top:2px}
.dpc-tab{position:relative;border:0;padding:7px 1px 9px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:13px;line-height:20px;cursor:pointer}
.dpc-tab:hover,.dpc-tab[data-active='true']{color:var(--dsw-alias-label-primary)}
.dpc-tab[data-active='true']::after,.dpc-tab:focus-visible::after{transform:scaleX(1)}
.dpc-tab::after{transform:scaleX(0);position:absolute;right:0;bottom:-1px;left:0;height:2px;border-radius:2px 2px 0 0;background:var(--dsw-alias-label-primary);content:''}
.dpc-tab:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:2px;color:var(--dsw-alias-label-primary)}
.dpc-tabPanel{display:flex;flex-direction:column;min-width:0;min-height:0;flex:1;padding-top:2px;overflow:hidden}
.dpc-tabPanel[hidden]{display:none}
.dpc-sourceButton[aria-busy=true]{position:relative}
.dpc-sourceButton[aria-busy=true]::after{content:'';position:absolute;inset:auto 10px 0;height:2px;border-radius:2px;background:var(--dsw-alias-state-business-primary);animation:dpc-show .16s step-end}
.dpc-catalog[aria-busy=true]{cursor:progress}
.dpc-tabPanel .dpc-scroll{scrollbar-gutter:stable}
.dpc-tabPanel .dpc-empty[role=status]{animation:dpc-show .16s step-end}
@media(prefers-reduced-motion:no-preference){
  @keyframes dpc-enter{from{opacity:.55;transform:translateX(8px)}}
  @keyframes dpc-return{from{opacity:.7;transform:translateX(-5px)}}
  @keyframes dpc-reveal{from{opacity:.6;transform:translateY(3px)}}
  .dpc-sources,.dpc-detail{animation:dpc-enter .17s cubic-bezier(.2,.7,.25,1)}
  .dpc-catalog:not([hidden]){animation:dpc-return .15s ease-out}
  .dpc-originPicker,.dpc-guide{animation:dpc-reveal .14s ease-out}
  .dpc-tab{transition:color .14s ease-out}
  .dpc-tab::after{transition:transform .15s ease-out}
  .dpc-shell .dpc-switch,.dpc-shell .dpc-choice{transition:opacity .12s ease-out .1s,background-color .15s}
}
@media(prefers-reduced-motion:reduce){
  .dpc-shell .dpc-switch,.dpc-shell .dpc-switchKnob{transition:none}
}
.dpc-pane{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0;flex:1;overflow:hidden}
.dpc-paneTop{display:flex;flex-direction:column;gap:10px;flex:none;position:sticky;top:0;z-index:1;background:var(--dsw-alias-bg-layer-2);padding-bottom:2px}
.dpc-scroll{flex:1;min-height:0;overflow-x:hidden;overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding:2px 2px 8px 0}
.dpc-head{display:flex;align-items:center;gap:8px}
.dpc-head h3{margin:0;font-size:13px;line-height:20px;font-weight:600}
.dpc-head>svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.dpc-intro{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dpc-listHead{display:flex;align-items:center;gap:8px;padding:0 2px;margin-top:2px;min-width:0}
.dpc-listHead h3{margin:0;font-size:13px;line-height:20px;font-weight:600;white-space:nowrap;flex:none}
.dpc-count{font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;white-space:nowrap;flex:none}
.dpc-countOn{color:var(--dsw-alias-label-primary)}
.dpc-countSep{color:var(--dsw-alias-label-tertiary)}
.dpc-countTotal{color:var(--dsw-alias-label-tertiary)}
.dpc-countTotal[data-has-off='true']{color:var(--dsw-alias-label-secondary)}
.dpc-spacer{flex:1;min-width:8px}
.dpc-toolbarSelect,.dpc-toolbarSearch{box-sizing:border-box;height:32px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:0 10px;outline:none;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px}
.dpc-toolbarSelect{width:auto;max-width:220px;flex:none}
.dpc-toolbarSearch{width:200px;min-width:140px;flex:none}
.dpc-toolbarSelect:focus-visible,.dpc-toolbarSearch:focus-visible{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.dpc-refresh{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;flex:none}
.dpc-refresh:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dpc-refresh:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.dpc-empty{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dpc-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:10px;margin:0;padding:0;list-style:none}
.dpc-card{display:flex;flex-direction:column;gap:8px;min-width:0;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-3);padding:12px 14px;cursor:pointer}
.dpc-card:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dpc-cardTop{display:flex;align-items:center;gap:8px}
.dpc-cardTitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px;font-weight:600;font-family:var(--ds-font-family-code)}
.dpc-cardDesc{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dpc-cardRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dpc-cardActions{display:flex;align-items:center;gap:6px;row-gap:4px;flex-wrap:wrap;justify-content:flex-end}
.dpc-tag{display:inline-flex;align-items:center;min-height:20px;border-radius:5px;padding:1px 6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;white-space:nowrap}
.dpc-tag[data-kind='source']{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);color:var(--dsw-alias-state-business-primary)}
.dpc-tag[data-kind='off']{background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,var(--dsw-alias-label-tertiary)) 12%,transparent);color:var(--dsw-alias-label-secondary)}
.dpc-cardActions{display:flex;align-items:center;gap:6px;margin-left:auto}
.dpc-banner{display:flex;align-items:flex-start;gap:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:10px 12px;background:var(--dsw-alias-bg-layer-3);font-size:13px;line-height:20px}
.dpc-banner[data-kind='ok']{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,transparent)}
.dpc-banner[data-kind='error']{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}
.dpc-banner[data-kind='info']{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent)}
.dpc-bannerBody{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.dpc-bannerHint{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dpc-form{display:flex;flex-direction:column;gap:10px}
.dpc-label{display:flex;flex-direction:column;gap:4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dpc-label>span:first-child{color:var(--dsw-alias-label-tertiary)}
.dpc-input,.dpc-textarea,.dpc-select{width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:7px 10px;outline:none;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dpc-textarea{min-height:320px;resize:vertical;font-family:var(--ds-font-family-code);line-height:1.5}
.dpc-textarea[data-short='true']{min-height:96px}
.dpc-input:focus-visible,.dpc-textarea:focus-visible,.dpc-select:focus-visible{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.dpc-checks{display:flex;gap:16px;font-size:13px;line-height:20px}
.dpc-checks label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.dpc-formError{margin:0;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
/* Import dialog: wider than the host's 380px default; the server list gets
   its own scroll so title, intro, and footer stay pinned. The doubled class
   beats the host dialog's module CSS regardless of injection order. */
.dpc-modalWide.dpc-modalWide{width:min(680px,100%)}
/* Editor dialogs (new skill / server): 640px wide so markdown bodies and
   command/arg/env lines stop wrapping mid-token; the content column scrolls
   on short viewports instead of clipping past the dialog edge. */
.dpc-modalForm.dpc-modalForm{width:min(760px,100%)}
.dpc-modalScroll.dpc-modalScroll{max-height:calc(100vh - 160px);overflow-y:auto}
.dpc-mdPreview{min-height:320px;max-height:60vh;overflow-y:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 12px;background:var(--dsw-alias-bg-layer-1);font-size:13px}
/* Rendered-markdown body (bundled marked + DOMPurify). */
.dpc-mdBody h1,.dpc-mdBody h2,.dpc-mdBody h3,.dpc-mdBody h4{margin:14px 0 6px;color:var(--dsw-alias-label-primary);line-height:1.4}
.dpc-mdBody h1{font-size:18px}.dpc-mdBody h2{font-size:16px}.dpc-mdBody h3{font-size:14px}.dpc-mdBody h4{font-size:13px}
.dpc-mdBody p{margin:6px 0;line-height:20px}
.dpc-mdBody ul,.dpc-mdBody ol{margin:6px 0;padding-left:20px}
.dpc-mdBody li{margin:2px 0;line-height:19px}
.dpc-mdBody code{font-family:var(--ds-font-family-code);font-size:12px;background:var(--dsw-alias-bg-layer-3);border-radius:4px;padding:1px 5px}
.dpc-mdBody pre{margin:8px 0;padding:10px 12px;overflow-x:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-3)}
.dpc-mdBody pre code{padding:0;background:transparent;font-size:12px;line-height:18px}
.dpc-mdBody a{color:var(--dsw-alias-state-business-primary)}
.dpc-mdBody blockquote{margin:8px 0;padding:2px 12px;border-left:3px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.dpc-mdBody table{border-collapse:collapse;margin:8px 0}
.dpc-mdBody th,.dpc-mdBody td{border:1px solid var(--dsw-alias-border-l2);padding:4px 10px;font-size:12px;line-height:18px}
.dpc-mdBody hr{border:0;border-top:1px solid var(--dsw-alias-border-l2);margin:12px 0}
.dpc-mdBody>*:first-child{margin-top:0}
.dpc-importScroll{display:flex;flex-direction:column;gap:14px;max-height:min(400px,52vh);overflow-y:auto;padding:2px 4px 2px 2px}
.dpc-importGroup{display:flex;flex-direction:column;gap:8px}
.dpc-importHead{display:flex;align-items:center;gap:8px;padding:0 2px}
.dpc-importCount{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dpc-importAll{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer}
/* Source filter chips. */
.dpc-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dpc-chip{border:1px solid var(--dsw-alias-border-l2);border-radius:999px;padding:2px 10px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:16px;cursor:pointer}
.dpc-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dpc-chip[data-active='true']{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.dpc-chip:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
/* Load-policy switch on skill cards (no form semantics — instant apply). */
.dpc-origin{padding:12px 2px;border-bottom:1px solid var(--dsw-alias-border-l2);font-size:14px}
.dpc-originName{flex:1;min-width:120px;overflow-wrap:anywhere}
.dpc-originName strong,.dpc-originGroup{font-size:14px;font-weight:600}
.dpc-originGroup{margin:10px 0 6px}
.dpc-originPicker{display:grid;gap:8px;padding-top:10px}
.dpc-originList{display:grid;gap:4px;max-height:210px;overflow:auto}
.dpc-originList label{display:flex;gap:8px;align-items:center;overflow-wrap:anywhere;font-size:13px;min-height:28px}
.dpc-switch{position:relative;flex:none;width:30px;height:18px;border:0;border-radius:999px;background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);cursor:pointer;transition:background .15s}
.dpc-switch[aria-checked='true']{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent);box-shadow:none}
.dpc-switchKnob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-primary);transition:left .15s}
.dpc-switch[aria-checked='true'] .dpc-switchKnob{left:14px;background:#fff}
.dpc-switch:disabled{opacity:.55;cursor:default}
.dpc-switch:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
/* Quiet inline link-button (open folder, homepage). */
.dpc-link{border:0;padding:0;background:transparent;color:var(--dsw-alias-state-business-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;text-decoration:none}
.dpc-link:hover{text-decoration:underline}
.dpc-link:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:2px}
/* Skill repositories list + add form. */
.dpc-rootsHead{margin-top:10px}
.dpc-roots{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.dpc-root{display:flex;align-items:center;gap:8px;min-width:0;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 12px;background:var(--dsw-alias-bg-layer-3)}
.dpc-rootLabel{flex:none;font-size:13px;line-height:18px;font-weight:600}
.dpc-rootPath{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code)}
.dpc-addRoot{border:1px dashed var(--dsw-alias-border-l2);border-radius:8px;padding:10px 12px}
.dpc-addRootRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dpc-addRootRow .dpc-select{width:auto;flex:none}
.dpc-addRootRow .dpc-input{flex:1;min-width:200px}
/* Market segments + env hint + MCP format preview. */
.dpc-segments{display:inline-flex;gap:4px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:3px;background:var(--dsw-alias-bg-layer-1)}
.dpc-segment{border:0;border-radius:6px;padding:4px 14px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.dpc-segment:hover{color:var(--dsw-alias-label-primary)}
.dpc-segment[data-active='true']{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-weight:600}
.dpc-segment:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.dpc-envHint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-label-secondary))}
.dpc-format{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 12px;background:var(--dsw-alias-bg-layer-1)}
.dpc-format summary{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}
.dpc-format summary:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:2px}
.dpc-format .dpc-form{margin-top:8px}
.dpc-formatHint{margin:2px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dpc-code{margin:4px 0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:8px 10px;overflow-x:auto;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code);font-size:11px;line-height:17px;white-space:pre}
/* Market detail modal. The host dialog card is a fixed 380px column with no
   scroll, which the long-form intros turn into a clipped strip — widen it
   (doubled selector outranks the module class regardless of style order),
   cap the height, and scroll inside the content region. */
.dpc-marketDialog.dpc-marketDialog{width:min(720px,100%);max-height:calc(100vh - 48px)}
.dpc-marketContent{overflow-y:auto;min-height:0}
.dpc-detailTagsRow{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 8px}
.dpc-detailDesc{margin:0;font-size:13px;line-height:20px}
.dpc-detailSection{margin-top:14px;display:flex;flex-direction:column;gap:6px}
.dpc-detailLabel{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.dpc-detailTags{display:flex;flex-wrap:wrap;gap:4px}
.dpc-skillList{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 18px}
.dpc-skillItem{display:flex;gap:8px;align-items:baseline;font-size:12px;line-height:18px;min-width:0}
.dpc-skillName{font-family:var(--ds-font-family-code);color:var(--dsw-alias-label-primary);white-space:nowrap;flex:none}
.dpc-skillDesc{color:var(--dsw-alias-label-secondary);min-width:0}
@media(max-width:560px){.dpc-skillList{grid-template-columns:minmax(0,1fr)}}
@media(max-width:680px){.dpc-cards{grid-template-columns:minmax(0,1fr)}}

.dpc-catalog:not([hidden]){display:flex;flex:1;min-height:0;flex-direction:column;gap:12px}
.dpc-shell{container-type:inline-size}
.dpc-head,.dpc-listHead,.dpc-cardRow,.dpc-cardActions{flex-wrap:wrap}
.dpc-toolbarSearch{flex:1;max-width:340px}
.dpc-rows{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.dpc-rows .dpc-card{border:none;border-radius:0;border-bottom:1px solid var(--dsw-alias-border-l2);background:transparent;padding:12px 6px;cursor:default}
.dpc-mcp{display:grid;grid-template-columns:minmax(0,1fr) 220px 220px;grid-template-rows:auto auto;
  align-items:center;gap:4px 24px;padding:10px 6px}
.dpc-skill[data-locked] .dpc-cardTop,.dpc-skill[data-locked] .dpc-cardDesc{opacity:.65}
.dpc-mcp:focus{outline:2px solid currentColor;outline-offset:-2px}
.dpc-mcp .dpc-cardTitle{flex:none;font-family:inherit}
.dpc-mcpName,.dpc-mcpAddr{grid-column:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dpc-mcpName{grid-row:1}
.dpc-mcpAddr{grid-row:2;display:block;-webkit-line-clamp:unset}
.dpc-mcpMeta{grid-column:2;grid-row:1;display:flex;align-items:center;gap:16px;min-width:0}
.dpc-mcpSource{flex:none;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.dpc-mcpSkills{flex:none;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dpc-mcpStatus{grid-column:3;grid-row:1;justify-self:end;max-width:100%;overflow:hidden;
  text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.dpc-mcpActions{grid-column:3;grid-row:2;justify-self:end;margin-left:0;flex-wrap:wrap}
.dpc-mcp>.dpc-intro,.dpc-mcp>.dpc-formError,.dpc-mcp>.dpc-result{grid-column:1/-1}
.dpc-tag[data-state="failed"],.dpc-tag[data-state="unavailable"]{color:var(--dsw-alias-state-error-primary)}
.dpc-tag[data-state="reconnecting"],.dpc-tag[data-state="connecting"],.dpc-tag[data-state="waiting-credentials"],.dpc-tag[data-state="waiting-authorization"]{color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-label-secondary))}
.dpc-rows .dpc-skill{flex-direction:row;align-items:center;gap:18px;padding:8px 6px}
.dpc-rows .dpc-hit .dpc-cardDesc{-webkit-line-clamp:1}
.dpc-skill{position:relative;overflow-wrap:anywhere}
.dpc-skill:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dpc-hit{display:flex;flex:1;min-width:0;width:100%;gap:4px;flex-direction:column;align-items:stretch;border:0;background:transparent;text-align:start;padding:0;font:inherit;color:inherit;cursor:pointer}
.dpc-hit::after{content:'';position:absolute;inset:0}
.dpc-hit:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dpc-hit .dpc-cardTitle{white-space:normal;overflow-wrap:anywhere;flex:initial}
.dpc-hit .dpc-cardTop{flex-wrap:wrap;gap:6px}
.dpc-skill .dpc-cardRow{position:relative;justify-content:flex-end;flex:none}
.dpc-rows .dpc-cardDesc{font-size:13px;line-height:20px}
.dpc-detail{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;gap:8px;overflow:hidden;overflow-wrap:anywhere}
.dpc-detailBody{min-height:0;overflow:auto;scrollbar-gutter:stable;padding:4px 4px 8px 2px}
.dpc-detailBody>*{flex-shrink:0}
.dpc-pick{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:12px;background:var(--dsw-alias-bg-layer-1);border:1px dashed var(--dsw-alias-border-l2);border-radius:10px}
.dpc-pick>button{flex:none;background:var(--dsw-alias-bg-layer-2);font-weight:500}
.dpc-pick>span,.dpc-pick>.dpc-input{flex:1 1 170px;min-width:0}
.dpc-pick>span{font-size:13px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dpc-detail h3,.dpc-detail p{margin:0;line-height:1.6}
.dpc-detail>.dpc-cardRow{flex:none;padding:4px 0}
.dpc-guide{margin:auto;text-align:center;max-width:460px;padding:24px 12px}
.dpc-guide p{line-height:1.7;color:var(--dsw-alias-label-secondary);margin:10px 0 20px}
.dpc-tag[data-state="connected"]{color:var(--dsw-alias-state-business-primary)}
.dpc-formError,.dpc-rows li{overflow-wrap:anywhere}
@container(max-width:680px){
.dpc-mcp{grid-template-columns:minmax(0,1fr) 220px;grid-template-rows:auto auto auto;gap:4px 16px}
.dpc-mcpName{grid-column:1;grid-row:1}
.dpc-mcpStatus{grid-column:2;grid-row:1}
.dpc-mcpMeta{grid-column:1;grid-row:2}
.dpc-mcpActions{grid-column:2;grid-row:2}
.dpc-mcpAddr{grid-column:1/-1;grid-row:3}
}
@container(max-width:520px){
.dpc-cards{grid-template-columns:minmax(0,1fr)}
.dpc-rows .dpc-skill{flex-direction:column;align-items:stretch;gap:4px}
.dpc-toolbarSelect{max-width:100%}
.dpc-listHead .dpc-spacer{display:none}
.dpc-mcp{grid-template-columns:minmax(0,1fr) 180px;grid-template-rows:auto auto auto auto}
.dpc-mcpMeta{grid-column:1/-1;grid-row:2}
.dpc-mcpAddr{grid-column:1/-1;grid-row:3}
.dpc-mcpActions{grid-column:2;grid-row:4}
}
@media(max-height:640px){
.dpc-catalog:not([hidden]),.dpc-pane{overflow-y:auto}
.dpc-paneTop{position:static}
.dpc-pane .dpc-scroll{flex:none;overflow:visible}
}

.dpc-choice{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;width:100%;height:34px;padding:0 12px;border:0;border-radius:var(--dsw-radius-control,8px);font:inherit;font-size:13px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer}
.dpc-choice>span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dpc-choice svg{flex:none;color:var(--dsw-alias-label-secondary)}
.dpc-choice:hover,.dpc-choice[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dpc-choice:disabled{opacity:.6;cursor:default}
.dpc-choice:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.dpc-choiceItem{display:flex;align-items:center;gap:16px;justify-content:space-between;width:100%;overflow-wrap:anywhere}
.dpc-choiceItem small{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dpc-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(142px,100%),1fr));gap:8px}
.dpc-filters>span,.dpc-label>span:has(.dpc-choice){display:block;min-width:0;width:100%}
.dpc-search .dpc-toolbarSearch{max-width:none}
.dpc-count{font-variant-numeric:tabular-nums;position:relative}
.dpc-loading{position:absolute;left:100%;padding-left:8px;white-space:nowrap;animation:dpc-show .18s step-end}
@keyframes dpc-show{from{opacity:0}to{opacity:1}}
.dpc-facts{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:baseline;gap:12px 20px;font-size:13px;padding:16px;background:var(--dsw-alias-bg-layer-1);border-radius:10px}
.dpc-facts strong{font-weight:500;color:var(--dsw-alias-label-secondary)}
.dpc-result{display:flex;align-items:baseline;gap:10px;min-height:20px;font-size:13px;line-height:20px;flex-wrap:wrap}
.dpc-editor{display:grid;grid-template-rows:auto minmax(0,1fr) auto;flex:1;min-height:0;min-width:0;gap:12px}
.dpc-editorTop{display:grid;gap:10px;justify-items:start}
.dpc-editorTop .dpc-segments,.dpc-example .dpc-segments{flex-wrap:wrap}
.dpc-editorScroll{overflow:auto;scrollbar-gutter:stable;padding:3px 10px 6px 3px;min-width:0}
.dpc-editorScroll .dpc-form,.dpc-editorScroll .dpc-label{min-width:0}
.dpc-editorScroll .dpc-importScroll{max-height:none;overflow:visible}
.dpc-scope,.dpc-footer{display:flex;align-items:center;gap:10px;font-size:13px;flex-wrap:wrap}
.dpc-scope .dpc-formatHint{margin:0}
.dpc-footer{border-top:1px solid var(--dsw-alias-border-l2);padding-top:12px}
.dpc-footer .dpc-formError{max-height:64px;overflow:auto;flex:1 1 45%}
.dpc-editor .dpc-textarea{resize:none;min-height:0;height:88px;overflow:auto}
.dpc-editor .dpc-json{height:clamp(128px,19vh,220px);line-height:21px}
.dpc-example{padding:12px;border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.dpc-example .dpc-code{background:transparent;border:none;font-size:13px;line-height:19px;white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}
.dpc-editor summary,.dpc-result summary,.dpc-formError summary{cursor:pointer}
@container(max-width:480px){
.dpc-filters{grid-template-columns:repeat(2,minmax(0,1fr))}
.dpc-filters>span:first-child:nth-last-child(3){grid-column:1/-1}
.dpc-loading{display:none}
.dpc-editorTop .dpc-segment,.dpc-example .dpc-segment{padding:4px 7px}
.dpc-scope .dpc-formatHint{display:none}
.dpc-facts{grid-template-columns:minmax(0,1fr);gap:6px}
}
`
