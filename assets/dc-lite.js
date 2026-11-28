/* Minimal renderer for the I.M.-Partner site template (sc-if, sc-for, {{holes}}, on* handlers, refs). */
(function () {
  'use strict';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function DCLogic(props) {
    this.props = props || {};
    this.state = {};
    this._rt = null;
  }
  DCLogic.prototype.setState = function (patch) {
    var p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
    if (!p) return;
    var next = {};
    var k;
    for (k in this.state) next[k] = this.state[k];
    for (k in p) next[k] = p[k];
    this.state = next;
    if (this._rt) this._rt.schedule();
  };
  window.DCLogic = DCLogic;

  var HOLE = /\{\{([\s\S]*?)\}\}/g;

  function lookup(expr, scope) {
    var e = expr.trim();
    if (e === 'true') return true;
    if (e === 'false') return false;
    if (e === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(e)) return Number(e);
    var parts = e.split('.');
    var cur = scope;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function evalAttr(raw, scope) {
    var m = /^\s*\{\{([\s\S]*?)\}\}\s*$/.exec(raw);
    if (m && raw.indexOf('{{') === raw.lastIndexOf('{{')) return lookup(m[1], scope);
    return raw.replace(HOLE, function (_, ex) {
      var v = lookup(ex, scope);
      return v == null || v === false ? '' : String(v);
    });
  }

  function child(scope, name, value) {
    var s = Object.create(scope);
    s[name] = value;
    return s;
  }

  // template node: [tag, attrs[[k,v]], children] | string
  function build(nodes, scope, out) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (typeof n === 'string') {
        var txt = n.indexOf('{{') >= 0 ? n.replace(HOLE, function (_, ex) {
          var v = lookup(ex, scope);
          return v == null || v === false ? '' : String(v);
        }) : n;
        out.push({ text: txt });
        continue;
      }
      var tag = n[0], attrs = n[1], kids = n[2];
      if (tag === 'sc-if') {
        var cond = null;
        for (var a = 0; a < attrs.length; a++) if (attrs[a][0] === 'value') cond = evalAttr(attrs[a][1], scope);
        if (cond) build(kids, scope, out);
        continue;
      }
      var forList = null, forAs = null;
      if (tag === 'sc-for') {
        for (var b = 0; b < attrs.length; b++) {
          if (attrs[b][0] === 'list') forList = evalAttr(attrs[b][1], scope);
          if (attrs[b][0] === 'as') forAs = attrs[b][1];
        }
        (forList || []).forEach(function (item, idx) { build(kids, child(child(scope, forAs, item), forAs + 'Index', idx), out); });
        continue;
      }
      for (var c = 0; c < attrs.length; c++) {
        if (attrs[c][0] === 'data-sc-for') forList = evalAttr(attrs[c][1], scope);
        if (attrs[c][0] === 'data-sc-as') forAs = attrs[c][1];
      }
      if (forList) {
        var stripped = [tag, attrs.filter(function (x) { return x[0] !== 'data-sc-for' && x[0] !== 'data-sc-as'; }), kids];
        forList.forEach(function (item) { build([stripped], child(scope, forAs, item), out); });
        continue;
      }
      out.push(vnode(tag, attrs, kids, scope));
    }
    return out;
  }

  function vnode(tag, attrs, kids, scope) {
    var v = { tag: tag, attrs: {}, events: {}, ref: null, value: undefined, hasValue: false, children: [] };
    for (var i = 0; i < attrs.length; i++) {
      var k = attrs[i][0], raw = attrs[i][1];
      if (k.indexOf('hint-') === 0) continue;
      var val = raw.indexOf('{{') >= 0 ? evalAttr(raw, scope) : raw;
      if (k === 'ref') { v.ref = typeof val === 'function' ? val : null; continue; }
      if (/^on[A-Z]/.test(k)) { if (typeof val === 'function') v.events[eventName(tag, k, attrs)] = val; continue; }
      if (k === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) { v.value = val == null ? '' : String(val); v.hasValue = true; continue; }
      if (val === false || val == null) continue;
      v.attrs[k] = val === true ? '' : String(val);
    }
    v.children = build(kids, scope, []);
    return v;
  }

  function eventName(tag, k, attrs) {
    var n = k.slice(2).toLowerCase();
    if (n === 'change') {
      if (tag === 'select') return 'change';
      var type = '';
      for (var i = 0; i < attrs.length; i++) if (attrs[i][0] === 'type') type = attrs[i][1];
      if (tag === 'textarea' || tag === 'input' && type !== 'checkbox' && type !== 'radio') return 'input';
    }
    if (n === 'doubleclick') return 'dblclick';
    return n;
  }

  function parseStyle(s) {
    var o = {};
    if (!s) return o;
    var depth = 0, start = 0, parts = [];
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ';' && depth === 0) { parts.push(s.slice(start, i)); start = i + 1; }
    }
    parts.push(s.slice(start));
    parts.forEach(function (p) {
      var j = p.indexOf(':');
      if (j < 0) return;
      var name = p.slice(0, j).trim(), value = p.slice(j + 1).trim();
      if (name) o[name] = value;
    });
    return o;
  }

  function applyStyle(el, oldS, newS) {
    if (oldS === newS) return;
    var a = parseStyle(oldS), b = parseStyle(newS), k;
    for (k in a) if (!(k in b)) el.style.removeProperty(k);
    for (k in b) {
      if (a[k] === b[k]) continue;
      var v = b[k], imp = '';
      if (/!important$/.test(v)) { imp = 'important'; v = v.replace(/\s*!important$/, ''); }
      el.style.setProperty(k, v, imp);
    }
  }

  function create(v, svg) {
    if (v.text !== undefined) return document.createTextNode(v.text);
    var isSvg = svg || v.tag === 'svg';
    var el = isSvg ? document.createElementNS(SVG_NS, v.tag) : document.createElement(v.tag);
    el._v = { tag: v.tag, attrs: {}, events: {}, ref: null, children: [] };
    update(el, v, isSvg && v.tag !== 'foreignObject');
    return el;
  }

  function update(el, v, svg) {
    var old = el._v;
    var k;
    for (k in old.attrs) if (!(k in v.attrs)) el.removeAttribute(k);
    for (k in v.attrs) {
      if (old.attrs[k] === v.attrs[k]) continue;
      if (k === 'style') applyStyle(el, old.attrs[k] || '', v.attrs[k]);
      else el.setAttribute(k, v.attrs[k]);
    }
    if (!el._h) el._h = {};
    for (k in v.events) {
      if (!(k in el._h)) {
        (function (type) {
          el.addEventListener(type, function (e) { var f = el._h[type]; if (f) f(e); });
        })(k);
      }
      el._h[k] = v.events[k];
    }
    for (k in el._h) if (!(k in v.events)) el._h[k] = null;
    patchChildren(el, el._v.children, v.children, svg);
    if (v.hasValue && el.value !== v.value) el.value = v.value;
    var newRef = v.ref, oldRef = old.ref;
    el._v = v;
    if (newRef && newRef !== oldRef) newRef(el);
  }

  function patchChildren(parent, oldKids, newKids, svg) {
    var nodes = parent._nodes || [];
    var next = [];
    for (var i = 0; i < newKids.length; i++) {
      var nv = newKids[i], ov = oldKids[i], node = nodes[i];
      if (node && ov && nv.text !== undefined && ov.text !== undefined) {
        if (ov.text !== nv.text) node.nodeValue = nv.text;
        next.push(node);
      } else if (node && ov && nv.tag && ov.tag === nv.tag) {
        update(node, nv, svg || nv.tag === 'svg');
        next.push(node);
      } else {
        var fresh = create(nv, svg);
        if (node) parent.replaceChild(fresh, node);
        else parent.appendChild(fresh);
        next.push(fresh);
      }
    }
    for (var j = newKids.length; j < nodes.length; j++) if (nodes[j].parentNode === parent) parent.removeChild(nodes[j]);
    parent._nodes = next;
  }

  function mount() {
    var tplEl = document.getElementById('dc-tpl');
    var propsEl = document.getElementById('dc-props');
    var root = document.getElementById('app');
    if (!tplEl || !root || typeof window.Component !== 'function') return;
    var tpl = JSON.parse(tplEl.textContent);
    var props = propsEl ? JSON.parse(propsEl.textContent) : {};
    var comp = new window.Component(props);
    comp.props = props;
    if (!comp.state) comp.state = {};
    var queued = false;
    var rt = {
      render: function () {
        queued = false;
        var vals = comp.renderVals();
        var kids = build(tpl, vals, []);
        root._v = root._v || { children: [] };
        patchChildren(root, root._v.children, kids, false);
        root._v.children = kids;
      },
      schedule: function () {
        if (queued) return;
        queued = true;
        Promise.resolve().then(rt.render);
      }
    };
    comp._rt = rt;
    rt.render();
    if (typeof comp.componentDidMount === 'function') comp.componentDidMount();
    window.addEventListener('pagehide', function () {
      if (typeof comp.componentWillUnmount === 'function') try { comp.componentWillUnmount(); } catch (e) {}
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
