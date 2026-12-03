(function () {
  "use strict";
  var API = "https://azslloqiccmupzqztibw.supabase.co/functions/v1/painel";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var tok = ""; try { tok = sessionStorage.getItem("dp_pt") || ""; } catch (e) { /* sem storage */ }
  var me = null, idleT = null, cur = "visao";

  /* ---- DOM seguro: nunca usa innerHTML com dados ---- */
  function h(tag, attrs, kids) {
    var e = document.createElement(tag), k;
    for (k in attrs || {}) { if (k === "class") e.className = attrs[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]); else if (k === "data-t") e.setAttribute(k, attrs[k]); else e.setAttribute(k, attrs[k]); }
    [].concat(kids == null ? [] : kids).forEach(function (c) { if (c == null) return; e.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c); });
    return e;
  }
  var money = function (c) { return (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); };
  var when = function (x) { return x ? new Date(x).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—"; };
  var ERR = { credenciais_invalidas: "Credenciais inválidas. Confira e-mail, senha, chave de acesso e código.", muitas_tentativas: "Muitas tentativas. Aguarde alguns minutos.", senha_fraca: "Senha fraca: use 12+ caracteres com maiúscula, minúscula e número.", senha_atual_incorreta: "Senha atual incorreta.", senha_incorreta: "Senha incorreta.", sem_permissao: "Seu perfil não tem permissão para isso.", duracao_invalida: "Duração inválida.", invalid_input: "Dados inválidos.", not_found: "Não encontrado.", troque_a_senha: "Troque a senha temporária primeiro.", db_error: "Erro no banco de dados.", auth_error: "Erro no serviço de autenticação." };
  function toast(t) { var el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 3500); }

  async function api(path, method, body) {
    var r;
    try { r = await fetch(API + path, { method: method || "GET", headers: Object.assign({ "x-panel-token": tok }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { var ne = new Error("Sem conexão com o servidor."); ne.code = "rede"; throw ne; }
    var d = {}; try { d = await r.json(); } catch (e) { /* sem corpo */ }
    if (!r.ok) {
      if (r.status === 401 && d.error === "sessao_invalida") { logout(true); }
      var er = new Error(ERR[d.error] || "Erro (" + r.status + ").");
      er.issued = Array.isArray(d.gerados) ? d.gerados : []; er.code = d.error; er.status = r.status; throw er;
    }
    return d;
  }

  /* ---- telas ---- */
  function screen(n) { $("#login").hidden = n !== "login"; $("#force").hidden = n !== "force"; $("#app").hidden = n !== "app"; }
  function logout(silent) {
    clearTimeout(idleT); document.querySelectorAll(".modal").forEach(function (el) { el.remove(); });
    $("#view").replaceChildren();
    if (tok && !silent) fetch(API + "/logout", { method: "POST", headers: { "x-panel-token": tok, "Content-Type": "application/json" }, body: "{}" }).catch(function () {});
    tok = ""; me = null; cur = "visao"; try { sessionStorage.removeItem("dp_pt"); } catch (e) { /* ok */ }
    screen("login"); $("#lErr").textContent = silent ? "Sessão encerrada. Entre novamente." : "";
  }
  function armIdle() { clearTimeout(idleT); idleT = setTimeout(function () { logout(true); }, 25 * 60000); }
  ["click", "keydown", "mousemove", "touchstart"].forEach(function (ev) { addEventListener(ev, function () { if (tok) armIdle(); }, { passive: true }); });

  $("#fLogin").addEventListener("submit", async function (e) {
    e.preventDefault(); var b = $("#lBtn"); b.disabled = true; $("#lErr").textContent = "";
    try {
      var d = await api("/login", "POST", { email: $("#lEmail").value, password: $("#lPass").value, key: $("#lKey").value, code: $("#lCode").value });
      tok = d.token; try { sessionStorage.setItem("dp_pt", tok); } catch (er) { /* ok */ }
      me = { email: d.email, role: d.role, must_change: d.must_change };
      ["#lPass", "#lKey", "#lCode"].forEach(function (s) { $(s).value = ""; });
      armIdle(); enter();
    } catch (er) { $("#lErr").textContent = er.message; $("#lCode").value = ""; }
    finally { b.disabled = false; }
  });
  $("#fForce").addEventListener("submit", async function (e) {
    e.preventDefault(); $("#fErr").textContent = "";
    if ($("#fNew").value !== $("#fNew2").value) { $("#fErr").textContent = "As senhas novas não coincidem."; return; }
    try { await api("/password/change", "POST", { current: $("#fCur").value, next: $("#fNew").value }); ["#fCur", "#fNew", "#fNew2"].forEach(function (s) { $(s).value = ""; }); me.must_change = false; enter(); toast("Senha alterada."); }
    catch (er) { $("#fErr").textContent = er.message; }
  });
  $("#bOut").addEventListener("click", function () { logout(false); });
  $("#bMenu").addEventListener("click", function () { $("#side").classList.toggle("open"); });

  var ICON = {
    visao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    usuarios: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 5.2a3.3 3.3 0 0 1 0 6.1M18 14.8c2 .7 3.2 2.4 3.5 5.2"/></svg>',
    tokens: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/></svg>',
    pedidos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 4h16v16H4z" stroke-linejoin="round"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
    auditoria: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    seguranca: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>'
  };
  var NAV = [["visao", "Visão geral", null], ["usuarios", "Usuários", null], ["tokens", "Tokens", null], ["pedidos", "Pedidos", ["dono", "administrador", "financeiro"]], ["auditoria", "Auditoria", ["dono", "administrador"]], ["seguranca", "Segurança", null]];
  function enter() {
    if (me.must_change) { screen("force"); return; }
    screen("app"); $("#whoEmail").textContent = me.email; $("#whoRole").textContent = me.role;
    var nav = $("#nav"); nav.textContent = "";
    NAV.forEach(function (n) {
      if (n[2] && n[2].indexOf(me.role) < 0) return;
      var b = h("button", { class: "nav", type: "button", "data-v": n[0], onclick: function () { go(n[0]); $("#side").classList.remove("open"); } }, [n[1]]);
      b.insertAdjacentHTML("afterbegin", ICON[n[0]]);       // ícones estáticos (sem dados de usuário)
      nav.appendChild(b);
    });
    go(cur);
  }
  function go(v) {
    cur = v;
    [].forEach.call(document.querySelectorAll(".nav"), function (b) { if (b.getAttribute("data-v") === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    var T = { visao: "Visão geral", usuarios: "Usuários", tokens: "Tokens de acesso", pedidos: "Pedidos e pagamentos", auditoria: "Auditoria", seguranca: "Segurança da conta" };
    $("#title").textContent = T[v]; $("#topTools").textContent = ""; var view = document.createElement("div"); $("#view").replaceChildren(view);
    var R = { visao: vVisao, usuarios: vUsuarios, tokens: vTokens, pedidos: vPedidos, auditoria: vAuditoria, seguranca: vSeguranca }[v];
    Promise.resolve(R(view)).catch(function (er) { view.appendChild(h("div", { class: "warn" }, [er.message])); });
  }

  /* ---- componentes ---- */
  function badge(t) {
    var c = { "ativo": "b-ok", "paid": "b-ok", "aguardando ativação": "b-wait", "pending": "b-wait", "expirado": "b-gray", "refunded": "b-gray", "revogado": "b-bad", "banido": "b-bad" }[t] || "b-gray";
    return h("span", { class: "badge " + c }, [{ paid: "pago", pending: "pendente", refunded: "reembolsado" }[t] || t]);
  }
  function table(cols, rows, empty) {
    var tb = h("tbody"), th = h("tr");
    cols.forEach(function (c) { th.appendChild(h("th", {}, [c])); });
    if (!rows.length) tb.appendChild(h("tr", {}, [h("td", { colspan: cols.length, class: "mut" }, [empty || "Nada por aqui ainda."])]));
    rows.forEach(function (r) { var tr = h("tr"); r.forEach(function (c) { tr.appendChild(h("td", {}, [c])); }); tb.appendChild(tr); });
    return h("div", { class: "tw" }, [h("table", {}, [h("thead", {}, [th]), tb])]);
  }
  function modal(title, body, actions) {
    var close = function () { m.remove(); };
    var m = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title, onclick: function (e) { if (e.target === m) close(); } }, [h("div", { class: "mbox" }, [h("h2", {}, [title]), body, h("div", { class: "row" }, actions(close))])]);
    document.body.appendChild(m); var f = m.querySelector("input,select,button"); if (f) f.focus(); return close;
  }
  var fld = function (label, input) { return h("div", { class: "fld" }, [h("label", {}, [label]), input]); };
  var copy = function (t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast("Copiado."); }, function () { toast("Não consegui copiar. Selecione e copie manualmente."); }); };

  /* ---- visões ---- */
  async function vVisao(v) {
    var s = await api("/stats");
    var card = function (k, val, sub) { return h("div", { class: "card" }, [h("div", { class: "k" }, [k]), h("div", { class: "v" }, [val]), h("div", { class: "s" }, [sub || " "])]); };
    v.appendChild(h("div", { class: "cards" }, [
      card("Usuários", String(s.usuarios || 0), "+" + (s.novos_7d || 0) + " nos últimos 7 dias"),
      card("Beta", (s.beta || 0) + " / " + (s.beta_vagas || 0), "vagas preenchidas"),
      card("Receita", money(s.receita_cents), (s.pedidos_pagos || 0) + " pedidos pagos"),
      card("Tokens ativos", String(s.tokens_ativos || 0), (s.tokens_aguardando || 0) + " aguardando ativação"),
      card("Tokens revogados", String(s.tokens_revogados || 0), (s.tokens_total || 0) + " emitidos no total")
    ]));
    function chart(titulo, arr, key, fmt, cls) {
      var max = Math.max.apply(null, arr.map(function (x) { return x[key]; }).concat([1]));
      var bars = h("div", { class: "bar" }, arr.map(function (x) { return h("i", { class: cls || "", style: "height:" + Math.max(2, Math.round(x[key] / max * 100)) + "%", "data-t": x.dia.slice(5).split("-").reverse().join("/") + ": " + fmt(x[key]) }); }));
      return h("div", { class: "card" }, [h("h3", {}, [titulo]), bars, h("div", { class: "axis" }, [h("span", {}, [arr.length ? arr[0].dia.slice(5).split("-").reverse().join("/") : ""]), h("span", {}, [arr.length ? arr[arr.length - 1].dia.slice(5).split("-").reverse().join("/") : ""])])]);
    }
    v.appendChild(h("div", { class: "grid2" }, [chart("Novos cadastros (14 dias)", s.cadastros_14d || [], "n", String), chart("Receita (14 dias)", s.receita_14d || [], "cents", money, "g")]));
  }

  async function vUsuarios(v) {
    var inp = h("input", { type: "search", placeholder: "Buscar por usuário, tag ou e-mail", "aria-label": "Buscar usuário" }), box = h("div");
    async function load() {
      var d = await api("/users?q=" + encodeURIComponent(inp.value.trim()));
      var canBan = ["dono", "administrador", "suporte"].indexOf(me.role) > -1;
      box.textContent = "";
      box.appendChild(table(["Usuário", "E-mail", "Cadastro", "Último acesso", "Beta", "Status", ""], d.users.map(function (u) {
        var banned = u.banned_until && new Date(u.banned_until).getTime() > Date.now();
        return [u.username + "#" + u.tag, u.email, when(u.created_at), when(u.last_sign_in_at), u.beta ? "sim" : "—", banned ? badge("banido") : badge("ativo"),
          canBan ? (banned ? h("button", { class: "btn ghost sm", type: "button", onclick: function () { unban(u); } }, ["Desbanir"]) : h("button", { class: "btn ghost sm", type: "button", onclick: function () { ban(u); } }, ["Banir"])) : ""];
      }), "Nenhum usuário encontrado."));
    }
    function ban(u) {
      var sel = h("select", {}, [["24", "24 horas"], ["168", "7 dias"], ["720", "30 dias"], ["perm", "Permanente"]].map(function (o) { return h("option", { value: o[0] }, [o[1]]); })), why = h("input", { type: "text", maxlength: "200", placeholder: "Motivo (fica na auditoria)" });
      modal("Banir " + u.username + "#" + u.tag, h("div", {}, [h("p", { class: "mut" }, ["O usuário perde o acesso e os apps vinculados são desconectados."]), fld("Duração", sel), fld("Motivo", why)]), function (close) {
        return [h("button", { class: "btn ghost", type: "button", onclick: close }, ["Cancelar"]), h("button", { class: "btn red", type: "button", onclick: async function () {
          try { await api("/users/ban", "POST", { user_id: u.id, hours: sel.value === "perm" ? null : Number(sel.value), reason: why.value }); close(); toast("Usuário banido."); load(); } catch (er) { toast(er.message); } } }, ["Confirmar banimento"])];
      });
    }
    async function unban(u) { if (!confirm("Desbanir " + u.username + "#" + u.tag + "?")) return; try { await api("/users/unban", "POST", { user_id: u.id }); toast("Usuário desbanido."); load(); } catch (er) { toast(er.message); } }
    var t; inp.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { load().catch(function (er) { toast(er.message); }); }, 350); });
    v.appendChild(h("div", { class: "tools" }, [inp])); v.appendChild(box); await load();
  }

  async function vTokens(v) {
    var isAdm = ["dono", "administrador"].indexOf(me.role) > -1, box = h("div");
    async function load() {
      var d = await api("/licenses"); box.textContent = "";
      box.appendChild(table(["Descrição", "Origem", "Duração", "Estado", "Dono", "Criado", "Expira", ""], d.licenses.map(function (l) {
        return [l.label, h("span", { class: "badge " + (l.origin === "duoly" ? "b-wait" : "b-gray") }, [l.origin === "duoly" ? "Duoly (pagamento)" : "Painel"]), l.duration, badge(l.state), l.owner || "—", when(l.created_at), l.state === "ativo" && !l.expires_at ? "nunca" : when(l.expires_at),
          isAdm && l.state !== "revogado" ? h("button", { class: "btn ghost sm", type: "button", onclick: function () { revoke(l); } }, ["Revogar"]) : ""];
      }), "Nenhum token emitido ainda."));
    }
    function revoke(l) { if (!confirm("Revogar este token? Ele para de valer imediatamente.\n\n" + l.label)) return; api("/licenses/revoke", "POST", { id: l.id }).then(function () { toast("Token revogado."); load(); }).catch(function (er) { toast(er.message); }); }
    function issue() {
      var sel = h("select", {}, [["1m", "1 mês"], ["3m", "3 meses"], ["6m", "6 meses"], ["1y", "1 ano"], ["perm", "Permanente"], ["custom", "Personalizado (dias e horas)"]].map(function (o) { return h("option", { value: o[0] }, [o[1]]); }));
      var days = h("input", { type: "number", min: "0", max: "3650", value: "0" }), hours = h("input", { type: "number", min: "0", max: "23", value: "0" }), qty = h("input", { type: "number", min: "1", max: "20", value: "1" }), label = h("input", { type: "text", maxlength: "50", placeholder: "Ex.: cortesia, parceiro, teste" });
      var custom = h("div", { class: "cols", hidden: "" }, [fld("Dias", days), fld("Horas (0 a 23)", hours)]);
      sel.addEventListener("change", function () { custom.hidden = sel.value !== "custom"; });
      modal("Gerar token", h("div", {}, [fld("Duração", sel), custom, fld("Quantidade (1 a 20)", qty), fld("Etiqueta (opcional)", label), h("p", { class: "mut" }, ["O prazo começa a contar quando o token é ativado no app. Permanente nunca expira (até ser revogado)."])]), function (close) {
        return [h("button", { class: "btn ghost", type: "button", onclick: close }, ["Cancelar"]), h("button", { class: "btn", type: "button", onclick: async function (event) {
          var button = event.currentTarget; if (button.disabled) return; button.disabled = true;
          try { var d = await api("/licenses/issue", "POST", { preset: sel.value, days: Number(days.value), hours: Number(hours.value), qty: Number(qty.value), label: label.value }); close(); show(d.tokens); await load(); } catch (er) { if (er.issued && er.issued.length) { close(); show(er.issued); } toast(er.message); } finally { button.disabled = false; } } }, ["Gerar"])];
      });
    }
    function show(tokens) {
      modal("Token gerado", h("div", {}, [h("div", { class: "warn" }, ["Copie agora. Por segurança, só o hash fica guardado: este código não aparece de novo."])].concat(tokens.map(function (t) { return h("div", { class: "tok" }, [h("code", { class: "mono" }, [t]), h("button", { class: "btn ghost sm", type: "button", onclick: function () { copy(t); } }, ["Copiar"])]); }))), function (close) {
        return [tokens.length > 1 ? h("button", { class: "btn ghost", type: "button", onclick: function () { copy(tokens.join("\n")); } }, ["Copiar todos"]) : null, h("button", { class: "btn", type: "button", onclick: close }, ["Já copiei"])].filter(Boolean);
      });
    }
    if (isAdm) $("#topTools").appendChild(h("button", { class: "btn", type: "button", onclick: issue }, ["Gerar token"]));
    v.appendChild(h("p", { class: "mut", style: "margin-top:0" }, ["Só valem no app tokens criados pelo Duoly (após pagamento validado) ou por este painel."])); v.appendChild(box); await load();
  }

  async function vPedidos(v) {
    var d = await api("/orders");
    v.appendChild(table(["Data", "Usuário", "Plano", "Valor", "Status", "Pago em"], d.orders.map(function (o) { return [when(o.created_at), o.usuario || "(conta excluída)", o.plano, money(o.valor_cents), badge(o.status), when(o.paid_at)]; }), "Nenhum pedido ainda."));
  }
  async function vAuditoria(v) {
    var d = await api("/audit");
    v.appendChild(table(["Quando", "Ação", "Detalhes", "IP"], d.audit.map(function (a) { return [when(a.at), a.action, a.detail ? JSON.stringify(a.detail) : "—", a.ip || "—"]; }), "Sem registros."));
  }

  function vSeguranca(v) {
    var cur = h("input", { type: "password", autocomplete: "current-password" }), n1 = h("input", { type: "password", autocomplete: "new-password" }), n2 = h("input", { type: "password", autocomplete: "new-password" }), msg = h("div", { class: "err" });
    var f1 = h("form", { class: "card", style: "max-width:460px;margin-bottom:16px", novalidate: "", onsubmit: async function (e) {
      e.preventDefault(); msg.textContent = ""; if (n1.value !== n2.value) { msg.textContent = "As senhas novas não coincidem."; return; }
      try { await api("/password/change", "POST", { current: cur.value, next: n1.value }); cur.value = n1.value = n2.value = ""; toast("Senha alterada. Outras sessões foram encerradas."); } catch (er) { msg.textContent = er.message; } } },
      [h("h2", { style: "margin-bottom:10px" }, ["Trocar senha"]), fld("Senha atual", cur), fld("Nova senha (12+ caracteres)", n1), fld("Repita a nova senha", n2), msg, h("button", { class: "btn", type: "submit" }, ["Salvar nova senha"])]);
    var pw = h("input", { type: "password", autocomplete: "current-password" }), out = h("div"), msg2 = h("div", { class: "err" });
    var f2 = h("form", { class: "card", style: "max-width:460px", novalidate: "", onsubmit: async function (e) {
      e.preventDefault(); msg2.textContent = ""; out.textContent = "";
      if (!confirm("Gerar um novo segredo do autenticador? O código antigo deixa de funcionar e as outras sessões são encerradas.")) return;
      try { var d = await api("/2fa/regenerate", "POST", { password: pw.value }); pw.value = "";
        out.appendChild(h("div", { class: "warn" }, ["Adicione este segredo ao seu aplicativo autenticador AGORA. Ele não aparece de novo."]));
        out.appendChild(h("div", { class: "tok" }, [h("code", { class: "mono" }, [d.secret]), h("button", { class: "btn ghost sm", type: "button", onclick: function () { copy(d.secret); } }, ["Copiar"])]));
        out.appendChild(h("p", { class: "mut" }, ["No aplicativo: adicionar conta, digitar chave manualmente, tipo baseado em tempo (TOTP), 6 dígitos, 30 segundos."]));
      } catch (er) { msg2.textContent = er.message; } } },
      [h("h2", { style: "margin-bottom:6px" }, ["Código do autenticador (2FA)"]), h("p", { class: "mut", style: "margin-top:0" }, ["Gere um novo segredo se achar que o atual foi exposto."]), fld("Sua senha", pw), msg2, h("button", { class: "btn ghost", type: "submit" }, ["Gerar novo segredo"]), out]);
    v.appendChild(f1); v.appendChild(f2);
  }

  /* ---- início ---- */
  if (tok) { api("/me").then(function (d) { me = d; armIdle(); enter(); }).catch(function () { logout(true); $("#lErr").textContent = ""; }); } else { screen("login"); }
})();
