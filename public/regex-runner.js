/* A página encerra este worker se a expressão exceder o tempo permitido. */
self.onmessage = ({data}) => {
  try {
    const regex = new RegExp(data.pattern, "giu");
    const spans = [];
    for (const match of data.text.matchAll(regex)) {
      if (match[0]) spans.push([match.index,match.index + match[0].length]);
      if (spans.length >= 250) break;
    }
    self.postMessage({spans});
  } catch { self.postMessage({error:"Expressão inválida."}); }
};
