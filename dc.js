/* A small player for screens designed in Claude Design.
   It reads the <x-dc> template and the Component script on the page,
   then draws the screen and keeps it up to date when it changes. */
(function () {
  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (p) {
    const next = typeof p === 'function' ? p(this.state, this.props) : p;
    this.state = Object.assign({}, this.state, next);
    schedule();
  };
  DCLogic.prototype.forceUpdate = function () { schedule(); };
  window.DCLogic = DCLogic;

  let comp = null, mount = null, tpl = null, queued = false, mounted = false;
  function schedule() { if (queued || !mounted) return; queued = true; requestAnimationFrame(() => { queued = false; render(); }); }

  const LIT = { 'true': true, 'false': false, 'null': null, 'undefined': undefined };
  function look(expr, scopes) {
    expr = expr.trim();
    if (expr in LIT) return LIT[expr];
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (/^'.*'$|^".*"$/.test(expr)) return expr.slice(1, -1);
    const parts = expr.split('.');
    for (let i = scopes.length - 1; i >= 0; i--) {
      const s = scopes[i];
      if (s && typeof s === 'object' && parts[0] in s) {
        let v = s[parts[0]];
        for (let k = 1; k < parts.length; k++) v = v == null ? undefined : v[parts[k]];
        return v;
      }
    }
    return undefined;
  }
  const ONE = /^\s*\{\{([^}]+)\}\}\s*$/;
  const ANY = /\{\{([^}]+)\}\}/g;
  const str = v => (v == null || v === false && false) ? '' : String(v);
  function interp(text, scopes) { return text.replace(ANY, (_, e) => { const v = look(e, scopes); return v == null ? '' : String(v); }); }
  const EVT = { doubleclick: 'dblclick', change: 'input' };

  function build(src, scopes, out) {
    for (let n = src.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        out.appendChild(document.createTextNode(n.nodeValue.indexOf('{{') < 0 ? n.nodeValue : interp(n.nodeValue, scopes)));
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (tag === 'sc-if') {
        const m = (n.getAttribute('value') || '').match(ONE);
        if (m && look(m[1], scopes)) build(n, scopes, out);
        continue;
      }
      if (tag === 'sc-for') {
        const m = (n.getAttribute('list') || '').match(ONE);
        const list = m ? look(m[1], scopes) : null;
        const as = n.getAttribute('as') || 'item';
        if (list && list.length) for (let i = 0; i < list.length; i++) { const sc = {}; sc[as] = list[i]; sc.index = i; build(n, scopes.concat([sc]), out); }
        continue;
      }
      if (tag === 'dc-import') {
        const make = window.DCImports && window.DCImports[n.getAttribute('name')];
        if (make) {
          const props = {};
          for (const at of Array.from(n.attributes)) { if (at.name.indexOf('hint-') === 0 || at.name === 'name') continue; const m = at.value.match(ONE); props[at.name] = m ? look(m[1], scopes) : at.value; }
          const node = make(props); if (node) out.appendChild(node);
        }
        continue;
      }
      const el = n.namespaceURI === 'http://www.w3.org/1999/xhtml' ? document.createElement(tag) : document.createElementNS(n.namespaceURI, n.tagName);
      for (const a of Array.from(n.attributes)) {
        const name = a.name;
        if (name.indexOf('hint-') === 0) continue;
        const m = a.value.match(ONE);
        if (m) {
          const v = look(m[1], scopes);
          if (/^on[A-Z]/.test(name) || (/^on/.test(name) && typeof v === 'function')) {
            if (typeof v === 'function') { const t = name.slice(2).toLowerCase(); (el._on || (el._on = {}))[EVT[t] || t] = v; }
            continue;
          }
          if (v === false || v == null) { if (/^(aria-|data-)/.test(name)) el.setAttribute(name, String(v)); continue; }
          el.setAttribute(name, v === true ? (/^(aria-|data-)/.test(name) ? 'true' : '') : String(v));
        } else {
          el.setAttribute(name, a.value.indexOf('{{') < 0 ? a.value : interp(a.value, scopes));
        }
      }
      if (tag === 'template') { out.appendChild(el); continue; }
      build(n, scopes, el);
      out.appendChild(el);
    }
  }

  function bind(el) {
    if (!el._on) return;
    el._bound = el._bound || {};
    for (const t in el._on) {
      if (el._bound[t]) continue;
      el._bound[t] = true;
      el.addEventListener(t, e => { const h = el._on && el._on[t]; if (h) h(e); });
    }
  }
  function sameKind(a, b) { return a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.localName === b.localName && a.namespaceURI === b.namespaceURI)); }
  function morph(live, next) {
    const lc = Array.from(live.childNodes), nc = Array.from(next.childNodes);
    for (let i = 0; i < nc.length; i++) {
      const a = lc[i], b = nc[i];
      if (!a) { live.appendChild(b); walkBind(b); continue; }
      if (!sameKind(a, b)) { live.replaceChild(b, a); walkBind(b); continue; }
      if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; continue; }
      if (a.nodeType !== 1) continue;
      for (const at of Array.from(a.attributes)) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
      for (const at of Array.from(b.attributes)) if (a.getAttribute(at.name) !== at.value) {
        a.setAttribute(at.name, at.value);
        if (at.name === 'value' && 'value' in a) a.value = at.value;
        if (at.name === 'checked') a.checked = true;
      }
      if (a.hasAttribute && !b.hasAttribute('checked') && a.checked && a.type === 'checkbox') a.checked = false;
      a._on = b._on; bind(a);
      morph(a, b);
    }
    for (let i = lc.length - 1; i >= nc.length; i--) live.removeChild(lc[i]);
  }
  function walkBind(n) { if (n.nodeType !== 1) return; bind(n); for (const c of n.children) walkBind(c); }

  function render() {
    const vals = comp.renderVals ? comp.renderVals() || {} : {};
    const frag = document.createElement('div');
    build(tpl, [vals], frag);
    if (!mounted) { while (frag.firstChild) mount.appendChild(frag.firstChild); walkBind(mount); }
    else { morph(mount, frag); if (comp.componentDidUpdate) comp.componentDidUpdate(); }
  }

  function start() {
    const holder = document.getElementById('dc-tpl');
    const x = holder ? holder.content.querySelector('x-dc') : document.querySelector('x-dc');
    if (!x) return;
    const helmet = x.querySelector('helmet');
    if (helmet) { Array.from(helmet.children).forEach(c => document.head.appendChild(document.importNode(c, true))); helmet.remove(); }
    tpl = x;
    mount = document.createElement('div');
    mount.className = 'dc-root';
    if (holder) holder.replaceWith(mount); else x.replaceWith(mount);
    const sc = document.querySelector('script[type="text/x-dc"]');
    let C = DCLogic;
    if (sc) { try { C = new Function('DCLogic', sc.textContent + '\n;return Component;')(DCLogic); } catch (e) { console.error(e); } }
    comp = new C({});
    if (!comp.state) comp.state = {};
    render();
    mounted = true;
    if (comp.componentDidMount) comp.componentDidMount();
    if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) setTimeout(() => t.scrollIntoView(), 60); }
    addEventListener('pagehide', () => { if (comp.componentWillUnmount) comp.componentWillUnmount(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
