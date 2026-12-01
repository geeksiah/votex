/* Votex embed loader. Usage:
   <script src="https://votex.eventpeepo.com/votex.js" data-event="slug" data-category="id" data-theme="light" async></script>
   Puts the voting widget right after this tag and keeps its height in step with the content. */
(function (w, d) {
  var s = d.querySelectorAll("script[data-event]");
  for (var i = 0; i < s.length; i++) mount(s[i]);

  function mount(el) {
    if (el.getAttribute("data-votex")) return;
    el.setAttribute("data-votex", "1");
    var a = d.createElement("a");
    a.href = el.src;
    var origin = a.protocol + "//" + a.hostname + (a.port && a.port !== "443" && a.port !== "80" ? ":" + a.port : "");
    var ev = el.getAttribute("data-event") || "";
    if (!/^[a-z0-9-]{1,60}$/.test(ev)) return;
    var q = [];
    var c = el.getAttribute("data-category") || "";
    var t = el.getAttribute("data-theme");
    if (/^[0-9a-f-]{36}$/i.test(c)) q.push("c=" + c);
    if (t === "light" || t === "dark") q.push("theme=" + t);
    if (el.getAttribute("data-background") === "transparent") q.push("bg=transparent");
    var f = d.createElement("iframe");
    f.src = origin + "/embed/" + ev + (q.length ? "?" + q.join("&") : "");
    f.title = "Vote";
    f.setAttribute("loading", "lazy");
    f.setAttribute("allow", "payment");
    f.setAttribute("allowtransparency", "true");
    f.style.cssText = "display:block;width:100%;min-height:520px;border:0;background:transparent";
    el.parentNode.insertBefore(f, el.nextSibling);
    var seen = false;
    w.addEventListener("message", function (e) {
      var m = e.data;
      if (e.origin !== origin || e.source !== f.contentWindow || !m) return;
      if (m.votex === "height" && m.value > 0) f.style.height = Math.ceil(m.value) + "px";
      // A new page opened inside the widget: bring its top into view.
      if (m.votex === "nav") {
        if (seen && f.getBoundingClientRect().top < 0) f.scrollIntoView();
        seen = true;
      }
    });
  }
})(window, document);
