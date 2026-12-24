export const datasets = [
  ["E-commerce","clientes","pedidos","total"],
  ["Hospital","pacientes","consultas","duracao"],
  ["Rede Social","perfis","posts","curtidas"],
  ["Escola","alunos","notas","pontos"],
].map(([label,people,items,metric]) => ({
  label, people, items, metric,
  setup: `BEGIN;
    CREATE TABLE IF NOT EXISTS ${people}(id INTEGER PRIMARY KEY,nome TEXT);
    CREATE TABLE IF NOT EXISTS ${items}(id INTEGER PRIMARY KEY,pessoa_id INTEGER REFERENCES ${people}(id),${metric} INTEGER);
    INSERT OR IGNORE INTO ${people} VALUES(1,'Ana'),(2,'Bia'),(3,'Caio');
    INSERT OR IGNORE INTO ${items} VALUES(1,1,8),(2,2,7),(3,1,5),(4,3,9);
    COMMIT;`,
  starter: `SELECT * FROM ${items};`,
  solution: `SELECT nome, SUM(${metric}) AS soma FROM ${people} JOIN ${items} ON ${people}.id = ${items}.pessoa_id GROUP BY nome ORDER BY soma DESC;`,
  expected: [["nome","soma"],["Ana",13],["Caio",9],["Bia",7]],
}));

export function compareGrid(expected: unknown[][], actual: unknown[][]) {
  return Array.from({length:Math.min(100, Math.max(expected.length,actual.length))}, (_,row) =>
    Array.from({length:Math.max(expected[row]?.length ?? 0,actual[row]?.length ?? 0)}, (_,col) => {
      const want = expected[row]?.[col], got = actual[row]?.[col];
      return {want, got, equal: want === got};
    }));
}

export function readCsv(text: string) {
  if (text.length > 512_000 || text.includes("\0")) throw Error("Use um CSV de até 500 KB em UTF-8.");
  const lines: string[][] = [];
  const first = text.split(/\r?\n/,1)[0].replace(/"(?:[^"]|"")*"/g,"");
  const separator = first.split(";").length > first.split(",").length ? ";" : ",";
  const source = text.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n") + "\n";
  let row: string[] = [], cell = "", inside = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (inside && source[i+1] === '"') { cell += '"'; i++; }
      else inside = !inside;
    } else if (!inside && (c === separator || c === "\n")) {
      row.push(cell); cell = "";
      if (row.length > 50) throw Error("Limite de 50 colunas.");
      if (c === "\n") {
        if (row.length > 1 || row[0]) lines.push(row);
        row = [];
        if (lines.length > 5001) throw Error("Limite de 5.000 linhas.");
      }
    } else cell += c;
  }
  const [header,...rows] = lines;
  if (inside || !rows.length || rows.some(r => r.length !== header.length)) throw Error("Verifique o cabeçalho, as aspas e a quantidade de colunas.");
  const columns = header.map((h,i) => (h.trim().normalize("NFD").replace(/\p{M}/gu,"").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,45) || "coluna") + "_" + (i+1));
  return {columns, rows};
}

export function explain(sql: string) {
  const clauses = [
    [/\bselect\b/i,"Seleciona as colunas ou expressões da saída."],
    [/\bjoin\b/i,"Combina registros das tabelas usando a condição de junção."],
    [/\bwhere\b/i,"Filtra as linhas antes de agrupar."],
    [/\bgroup\s+by\b/i,"Agrupa linhas para calcular resultados por grupo."],
    [/\bhaving\b/i,"Filtra resultados depois da agregação."],
    [/\border\s+by\b/i,"Ordena a saída. DESC inverte a ordem."],
    [/\blimit\b/i,"Restringe a quantidade de linhas retornadas."],
    [/\b(insert|delete|update|create|drop)\b/i,"Altera dados ou a estrutura do banco local."],
  ] as const;
  return clauses.filter(([pattern]) => pattern.test(sql)).map(([,description]) => description).join(" ") || "Ainda não reconheço essa estrutura.";
}
