#import "@preview/glossarium:0.5.10": make-glossary, register-glossary, print-glossary
#set text(font: ("Noto Sans CJK TC", "Noto Sans"), size: 10pt)
#show: make-glossary
#let terms = (
  (key: "pos", short: "POS", long: "銷售點系統", description: "本手冊所指的橘點收銀應用程式。"),
)
#register-glossary(terms)
= 預檢
本機 POS 手冊會說明 @pos 的日常操作。
#print-glossary(terms, show-all: true)
