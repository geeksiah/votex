/* Votex block editor. No build step: uses the WordPress globals. */
(function (wp) {
  var el = wp.element.createElement;
  var __ = wp.i18n.__;
  var be = wp.blockEditor;
  var c = wp.components;

  function clean(v) {
    return String(v || "").trim().toLowerCase();
  }

  /** Accepts a link name ("ama-2026") or a pasted link or shortcode, and keeps the event and category. */
  function fromPaste(text) {
    var t = String(text || "");
    var out = {};
    var m = /event="([a-z0-9-]{1,60})"/i.exec(t) || /data-event="([a-z0-9-]{1,60})"/i.exec(t) || /\/(?:embed\/)?([a-z0-9-]{1,60})(?:[/?#]|$)/i.exec(t.replace(/^https?:\/\/[^/]+/i, ""));
    if (m) out.event = m[1].toLowerCase();
    var k = /category="([0-9a-f-]{36})"/i.exec(t) || /[?&]c=([0-9a-f-]{36})/i.exec(t) || /\/c\/([0-9a-f-]{36})/i.exec(t);
    if (k) out.category = k[1].toLowerCase();
    return out;
  }

  wp.blocks.registerBlockType("votex/voting", {
    edit: function (props) {
      var a = props.attributes;
      var set = props.setAttributes;
      var valid = /^[a-z0-9-]{1,60}$/.test(a.event);
      var blockProps = be.useBlockProps ? be.useBlockProps() : {};

      var controls = el(
        be.InspectorControls,
        null,
        el(
          c.PanelBody,
          { title: __("Voting", "votex"), initialOpen: true },
          el(c.TextControl, {
            label: __("Event link name", "votex"),
            help: __("From your event's Share page in Votex, e.g. ama-2026. You can paste the whole link or shortcode.", "votex"),
            value: a.event,
            onChange: function (v) {
              var p = fromPaste(v);
              set({ event: p.event || clean(v), category: p.category || a.category });
            },
          }),
          el(c.TextControl, {
            label: __("Category (optional)", "votex"),
            help: __("Leave empty to show every category.", "votex"),
            value: a.category,
            onChange: function (v) {
              var p = fromPaste(v);
              set({ category: p.category || clean(v) });
            },
          }),
          el(c.SelectControl, {
            label: __("Look", "votex"),
            value: a.theme,
            options: [
              { label: __("Match the visitor's device", "votex"), value: "" },
              { label: __("Light", "votex"), value: "light" },
              { label: __("Dark", "votex"), value: "dark" },
            ],
            onChange: function (v) {
              set({ theme: v });
            },
          }),
          el(c.ToggleControl, {
            label: __("See-through background", "votex"),
            checked: !!a.transparent,
            onChange: function (v) {
              set({ transparent: !!v });
            },
          })
        )
      );

      var body = valid
        ? el(wp.serverSideRender || wp.editor.ServerSideRender, { block: "votex/voting", attributes: a })
        : el(
            c.Placeholder,
            { icon: "yes-alt", label: __("Votex voting", "votex"), instructions: __("Paste your event link from Votex.", "votex") },
            el(c.TextControl, {
              value: a.event,
              placeholder: "https://votex.eventpeepo.com/ama-2026",
              onChange: function (v) {
                var p = fromPaste(v);
                set({ event: p.event || clean(v), category: p.category || a.category });
              },
            })
          );

      return el("div", blockProps, controls, body);
    },
    save: function () {
      return null;
    },
  });
})(window.wp);
