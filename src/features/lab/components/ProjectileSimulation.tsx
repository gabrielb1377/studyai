"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { useExperiencePreferences } from "@/features/preferences/ExperiencePreferences";

const gravity = 9.81;
const launchSpeed = 20;
const mediaQuery = "(prefers-reduced-motion: reduce)";
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function subscribeToMotion(onChange: () => void) {
  const media = window.matchMedia(mediaQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function ProjectileSimulation() {
  const id = useId();
  const [angle, setAngle] = useState(45);
  const [elapsed, setElapsed] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [running, setRunning] = useState(false);
  const { reducedMotion } = useExperiencePreferences();
  const systemReducedMotion = useSyncExternalStore(subscribeToMotion, () => window.matchMedia(mediaQuery).matches, () => false);
  const manualOnly = reducedMotion || systemReducedMotion;
  const radians = angle * Math.PI / 180;
  const vx = launchSpeed * Math.cos(radians);
  const vy = launchSpeed * Math.sin(radians);
  const duration = 2 * vy / gravity;
  const time = Math.min(elapsed, duration);
  const playing = running && !manualOnly && time < duration;
  const x = (t: number) => vx * t;
  const y = (t: number) => Math.max(0, vy * t - gravity * t * t / 2);
  const svgX = (t: number) => 32 + x(t) * 6;
  const svgY = (t: number) => 150 - y(t) * 6;
  const path = Array.from({ length: 41 }, (_, step) => {
    const t = duration * step / 40;
    return `${svgX(t)},${svgY(t)}`;
  }).join(" ");

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      const delta = (now - previous) * speed / 1000;
      previous = now;
      setElapsed((current) => Math.min(duration, current + delta));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration, playing, speed]);

  return (
    <details className="mb-5 rounded-lg border bg-card" onToggle={(event) => {
      if (!event.currentTarget.open) setRunning(false);
    }}>
      <summary className="cursor-pointer px-4 py-3 font-medium">Simulação: lançamento oblíquo</summary>
      <div className="grid min-w-0 gap-4 border-t p-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <figure className="min-w-0 space-y-2">
          <svg viewBox="0 0 300 174" className="block w-full rounded-md bg-background" role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}>
            <title id={`${id}-title`}>Trajetória de um projétil</title>
            <desc id={`${id}-description`}>A curva mostra a altura em função da distância. Um marcador indica a posição no tempo selecionado.</desc>
            <path d="M32 16 V150 H284" fill="none" stroke="var(--muted-foreground)" />
            <text x="36" y="16" fontSize="11" fill="var(--foreground)">Altura (m)</text>
            <text x="284" y="167" textAnchor="end" fontSize="11" fill="var(--foreground)">Distância (m)</text>
            <polyline points={path} fill="none" stroke="var(--primary)" strokeWidth="2" />
            <circle cx={svgX(time)} cy={svgY(time)} r="5" fill="var(--foreground)" />
          </svg>
          <figcaption className="text-sm text-muted-foreground">
            Em solo plano, com velocidade inicial de 20 m/s e sem resistência do ar, 45° maximiza o alcance.
            Aumente o ângulo e compare o alcance com a altura máxima.
          </figcaption>
        </figure>
        <div className="min-w-0 space-y-3 text-sm">
          <label className="block" htmlFor={`${id}-angle`}>Ângulo de lançamento: {angle}°</label>
          <input id={`${id}-angle`} type="range" min="15" max="75" step="5" value={angle}
            className="block h-6 w-full accent-primary"
            onChange={(event) => {
              setAngle(event.currentTarget.valueAsNumber);
              setElapsed(0);
              setRunning(false);
            }}
          />
          <label className="block" htmlFor={`${id}-time`}>Tempo do voo</label>
          <input id={`${id}-time`} type="range" min="0" max={duration} step="any" value={time}
            aria-valuetext={`${number.format(time)} segundos`}
            className="block h-6 w-full accent-primary"
            onChange={(event) => {
              setElapsed(event.currentTarget.valueAsNumber);
              setRunning(false);
            }}
            onKeyDown={(event) => {
              const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
              if (!direction) return;
              event.preventDefault();
              setElapsed(Math.max(0, Math.min(duration, time + direction * 0.1)));
              setRunning(false);
            }}
          />
          {manualOnly ? (
            <p className="text-muted-foreground">Movimento reduzido ativo. Use o controle de tempo para explorar a trajetória.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => {
                if (playing) {
                  setRunning(false);
                } else {
                  if (time >= duration) setElapsed(0);
                  setRunning(true);
                }
              }}>{playing ? "Pausar" : "Reproduzir"}</Button>
              <label htmlFor={`${id}-speed`}>Velocidade</label>
              <select id={`${id}-speed`} value={speed} className="rounded-md border bg-background px-2 py-1"
                onChange={(event) => setSpeed(Number(event.currentTarget.value))}
              >
                <option value={0.5}>0,5×</option>
                <option value={1}>1×</option>
                <option value={2}>2×</option>
              </select>
            </div>
          )}
          <p aria-live={playing ? "off" : "polite"} className="tabular-nums">
            Em {number.format(time)} s: distância {number.format(x(time))} m, altura {number.format(y(time))} m.
          </p>
          <p className="tabular-nums text-muted-foreground">
            Alcance total: {number.format(x(duration))} m. Altura máxima: {number.format(y(duration / 2))} m.
          </p>
        </div>
      </div>
    </details>
  );
}
