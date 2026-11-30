# Rendert eine TRMNL-Vorlage lokal mit dem Liquid-Gem (wie TRMNL, ohne dessen Zusatzfilter).
# Aufruf: ruby render.rb <vorlage.liquid> <ausgabe.html> <variablen.json>
# variablen.json: {"IDX_0": {...}, …, "trmnl": {"user": {"utc_offset": 3600}}, "test_jetzt": 1796…}
require "liquid"
require "json"
vorlage, ausgabe, vars = ARGV
tpl = Liquid::Template.parse(File.read(vorlage, encoding: "UTF-8"), error_mode: :strict)
html = tpl.render!(JSON.parse(File.read(vars, encoding: "UTF-8")), strict_variables: false)
File.write(ausgabe, <<~HTML, encoding: "UTF-8")
  <!doctype html><html><head><meta charset="utf-8">
  <style>html,body{margin:0;padding:0;width:800px;height:480px;overflow:hidden;background:#fff}</style>
  </head><body>#{html}</body></html>
HTML
