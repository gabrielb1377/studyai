/**
 * SIM-1 — Laboratórios virtuais determinísticos.
 * Funções puras, executadas no cliente, sem serviços pagos, rede ou aleatoriedade: os mesmos parâmetros
 * produzem sempre a mesma série, o mesmo resumo e a mesma legenda textual (equivalente acessível do gráfico).
 */

export interface SimParam {
  readonly id: string;
  readonly label: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
}

export interface SimPoint {
  readonly x: number;
  readonly y: number;
}

export interface SimResult {
  readonly series: readonly SimPoint[];
  readonly xLabel: string;
  readonly yLabel: string;
  /** Resultados numéricos nomeados. */
  readonly outputs: readonly { label: string; value: string }[];
  /** Legenda em texto descrevendo o gráfico para quem não o enxerga. */
  readonly caption: string;
}

export interface SimDefinition {
  readonly id: string;
  readonly title: string;
  readonly discipline: "Física" | "Química" | "Biologia" | "Matemática" | "Circuitos";
  readonly description: string;
  readonly params: readonly SimParam[];
  readonly run: (values: Readonly<Record<string, number>>) => SimResult;
}

const r4 = (value: number) => Math.round(value * 10_000) / 10_000;
const fmt = (value: number, digits = 3) => {
  const rounded = Number(value.toFixed(digits));
  return Number.isFinite(rounded) ? rounded.toLocaleString("pt-BR", { maximumFractionDigits: digits }) : "indefinido";
};
const linspace = (from: number, to: number, count: number) => Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

const projectile: SimDefinition = {
  id: "projectile",
  title: "Lançamento oblíquo",
  discipline: "Física",
  description: "Trajetória sem resistência do ar a partir da velocidade, do ângulo e da gravidade.",
  params: [
    { id: "v0", label: "Velocidade inicial", unit: "m/s", min: 1, max: 100, step: 1, default: 30 },
    { id: "angle", label: "Ângulo", unit: "°", min: 5, max: 85, step: 1, default: 45 },
    { id: "g", label: "Gravidade", unit: "m/s²", min: 1.6, max: 25, step: 0.1, default: 9.8 },
  ],
  run: ({ v0, angle, g }) => {
    const theta = (angle * Math.PI) / 180;
    const flight = (2 * v0 * Math.sin(theta)) / g;
    const range = v0 * Math.cos(theta) * flight;
    const height = (v0 * Math.sin(theta)) ** 2 / (2 * g);
    const series = linspace(0, flight, 41).map((t) => ({ x: r4(v0 * Math.cos(theta) * t), y: r4(Math.max(0, v0 * Math.sin(theta) * t - 0.5 * g * t * t)) }));
    return {
      series,
      xLabel: "Alcance horizontal (m)",
      yLabel: "Altura (m)",
      outputs: [
        { label: "Tempo de voo", value: `${fmt(flight)} s` },
        { label: "Alcance", value: `${fmt(range)} m` },
        { label: "Altura máxima", value: `${fmt(height)} m` },
      ],
      caption: `A trajetória parte do solo, sobe até ${fmt(height)} m e volta ao solo após ${fmt(range)} m de alcance, em ${fmt(flight)} s.`,
    };
  },
};

const circuit: SimDefinition = {
  id: "circuit",
  title: "Circuito de resistores (Lei de Ohm)",
  discipline: "Circuitos",
  description: "Resistência equivalente, corrente e potência para dois resistores em série (modo 0) ou paralelo (modo 1).",
  params: [
    { id: "voltage", label: "Tensão da fonte", unit: "V", min: 1, max: 48, step: 1, default: 12 },
    { id: "r1", label: "Resistor 1", unit: "Ω", min: 1, max: 1000, step: 1, default: 100 },
    { id: "r2", label: "Resistor 2", unit: "Ω", min: 1, max: 1000, step: 1, default: 220 },
    { id: "mode", label: "Associação (0 = série, 1 = paralelo)", unit: "", min: 0, max: 1, step: 1, default: 0 },
  ],
  run: ({ voltage, r1, r2, mode }) => {
    const parallel = mode >= 1;
    const req = parallel ? (r1 * r2) / (r1 + r2) : r1 + r2;
    const current = voltage / req;
    const series = linspace(0, voltage, 25).map((v) => ({ x: r4(v), y: r4(v / req) }));
    return {
      series,
      xLabel: "Tensão (V)",
      yLabel: "Corrente (A)",
      outputs: [
        { label: "Associação", value: parallel ? "paralelo" : "série" },
        { label: "Resistência equivalente", value: `${fmt(req)} Ω` },
        { label: "Corrente total", value: `${fmt(current, 4)} A` },
        { label: "Potência dissipada", value: `${fmt(voltage * current)} W` },
      ],
      caption: `Reta crescente: corrente proporcional à tensão com inclinação 1/${fmt(req)} A/V; na tensão de ${fmt(voltage, 0)} V a corrente é ${fmt(current, 4)} A.`,
    };
  },
};

const dilution: SimDefinition = {
  id: "dilution",
  title: "Diluição e pH",
  discipline: "Química",
  description: "Concentração final após diluir uma solução (C₁V₁ = C₂V₂) e pH de um ácido forte monoprótico.",
  params: [
    { id: "c1", label: "Concentração inicial", unit: "mol/L", min: 0.001, max: 12, step: 0.001, default: 1 },
    { id: "v1", label: "Volume da alíquota", unit: "mL", min: 1, max: 500, step: 1, default: 10 },
    { id: "v2", label: "Volume final", unit: "mL", min: 1, max: 5000, step: 1, default: 100 },
  ],
  run: ({ c1, v1, v2 }) => {
    const volume = Math.max(v1, v2);
    const c2 = (c1 * v1) / volume;
    const ph = -Math.log10(c2);
    const series = linspace(v1, Math.max(v1 * 2, volume), 25).map((v) => ({ x: r4(v), y: r4((c1 * v1) / v) }));
    return {
      series,
      xLabel: "Volume final (mL)",
      yLabel: "Concentração (mol/L)",
      outputs: [
        { label: "Concentração final", value: `${fmt(c2, 5)} mol/L` },
        { label: "Fator de diluição", value: `${fmt(volume / v1)}×` },
        { label: "pH (ácido forte monoprótico)", value: fmt(ph, 2) },
      ],
      caption: `A concentração cai de forma inversamente proporcional ao volume: de ${fmt(c1, 3)} para ${fmt(c2, 5)} mol/L (pH ${fmt(ph, 2)}).`,
    };
  },
};

const logistic: SimDefinition = {
  id: "logistic",
  title: "Crescimento populacional logístico",
  discipline: "Biologia",
  description: "População que cresce até a capacidade de suporte do ambiente.",
  params: [
    { id: "n0", label: "População inicial", unit: "indivíduos", min: 1, max: 1000, step: 1, default: 20 },
    { id: "rate", label: "Taxa de crescimento", unit: "por dia", min: 0.05, max: 1.5, step: 0.05, default: 0.4 },
    { id: "capacity", label: "Capacidade de suporte", unit: "indivíduos", min: 100, max: 5000, step: 50, default: 1000 },
    { id: "days", label: "Duração", unit: "dias", min: 5, max: 60, step: 1, default: 30 },
  ],
  run: ({ n0, rate, capacity, days }) => {
    const start = Math.min(n0, capacity);
    const at = (t: number) => capacity / (1 + ((capacity - start) / start) * Math.exp(-rate * t));
    const series = linspace(0, days, 31).map((t) => ({ x: r4(t), y: r4(at(t)) }));
    const half = start >= capacity / 2 ? 0 : Math.log((capacity - start) / start) / rate;
    return {
      series,
      xLabel: "Tempo (dias)",
      yLabel: "População",
      outputs: [
        { label: "População final", value: fmt(at(days), 1) },
        { label: "Dia em que atinge metade da capacidade", value: half > days ? `após ${fmt(days, 0)} dias` : fmt(half, 1) },
      ],
      caption: `Curva em S: cresce quase exponencialmente no início e estabiliza perto de ${fmt(capacity, 0)} indivíduos; termina em ${fmt(at(days), 1)}.`,
    };
  },
};

const quadratic: SimDefinition = {
  id: "quadratic",
  title: "Função quadrática",
  discipline: "Matemática",
  description: "Raízes, vértice e gráfico de y = ax² + bx + c.",
  params: [
    { id: "a", label: "a", unit: "", min: -5, max: 5, step: 0.5, default: 1 },
    { id: "b", label: "b", unit: "", min: -10, max: 10, step: 0.5, default: -2 },
    { id: "c", label: "c", unit: "", min: -20, max: 20, step: 0.5, default: -3 },
  ],
  run: ({ a, b, c }) => {
    const series = linspace(-10, 10, 41).map((x) => ({ x: r4(x), y: r4(a * x * x + b * x + c) }));
    if (a === 0) {
      const outputs = [{ label: "Tipo", value: "função afim (a = 0)" }, ...(b !== 0 ? [{ label: "Raiz", value: fmt(-c / b) }] : [])];
      return { series, xLabel: "x", yLabel: "y", outputs, caption: "Com a = 0 o gráfico é uma reta." };
    }
    const delta = b * b - 4 * a * c;
    const vx = -b / (2 * a);
    const vy = a * vx * vx + b * vx + c;
    const roots = delta < 0 ? "sem raízes reais" : delta === 0 ? fmt(vx) : `${fmt((-b - Math.sqrt(delta)) / (2 * a))} e ${fmt((-b + Math.sqrt(delta)) / (2 * a))}`;
    return {
      series,
      xLabel: "x",
      yLabel: "y",
      outputs: [
        { label: "Discriminante (Δ)", value: fmt(delta) },
        { label: "Raízes", value: roots },
        { label: "Vértice", value: `(${fmt(vx)}; ${fmt(vy)})` },
        { label: "Concavidade", value: a > 0 ? "para cima" : "para baixo" },
      ],
      caption: `Parábola com concavidade ${a > 0 ? "para cima" : "para baixo"} e vértice em (${fmt(vx)}; ${fmt(vy)}); ${delta < 0 ? "não cruza o eixo x" : "cruza o eixo x em " + roots}.`,
    };
  },
};

export const SIMULATIONS: readonly SimDefinition[] = [projectile, circuit, dilution, logistic, quadratic];

export function simulationById(id: string): SimDefinition | undefined {
  return SIMULATIONS.find((sim) => sim.id === id);
}

export function defaultValues(sim: SimDefinition): Record<string, number> {
  return Object.fromEntries(sim.params.map((param) => [param.id, param.default]));
}

/** Aplica limites e passo de cada parâmetro; valores inválidos voltam ao padrão. Nunca lança. */
export function clampValues(sim: SimDefinition, raw: Readonly<Record<string, unknown>>): Record<string, number> {
  const values: Record<string, number> = {};
  for (const param of sim.params) {
    const candidate = typeof raw[param.id] === "number" && Number.isFinite(raw[param.id]) ? (raw[param.id] as number) : param.default;
    const bounded = Math.min(param.max, Math.max(param.min, candidate));
    const snapped = Math.round((bounded - param.min) / param.step) * param.step + param.min;
    values[param.id] = Math.min(param.max, Number(snapped.toFixed(6)));
  }
  return values;
}

export function runSimulation(id: string, raw: Readonly<Record<string, unknown>> = {}) {
  const sim = simulationById(id);
  if (!sim) throw new Error("Simulação desconhecida.");
  const values = clampValues(sim, raw);
  return { sim, values, result: sim.run(values) };
}

/** Pontos do gráfico em coordenadas de um viewBox SVG, para renderização sem biblioteca externa. */
export function toSvgPath(series: readonly SimPoint[], width: number, height: number, pad = 8): string {
  if (series.length === 0) return "";
  const xs = series.map((p) => p.x);
  const ys = series.map((p) => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => pad + (x1 === x0 ? 0 : ((x - x0) / (x1 - x0)) * (width - 2 * pad));
  const sy = (y: number) => height - pad - (y1 === y0 ? 0 : ((y - y0) / (y1 - y0)) * (height - 2 * pad));
  return series.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");
}
