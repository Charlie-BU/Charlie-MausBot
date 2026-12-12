import { useEffect, useRef, useState } from "react";
import { chooseGlyph, INKS, type Shape } from "../../shared/glyph";
import { useHasLiveReply } from "@/state/live-reply";
import { avatarMarks } from "@/lib/avatar-marks";
import type { BotAvatarProps } from "./Avatar";
import "./glyph.css";

const paths: Record<Shape, string> = {
  blob: "M50 7a43 43 0 1 1 0 86 43 43 0 1 1 0-86",
  cloud: "M16 76C-4 73 4 49 11 42C9 20 35 5 53 17C75 6 95 25 90 46C106 72 80 87 62 83C47 92 25 90 16 76Z",
  square: "M21 9H79Q91 9 91 21V79Q91 91 79 91H21Q9 91 9 79V21Q9 9 21 9",
  sparkle: "M50 1Q65 1 72 28Q99 35 99 50Q99 65 72 72Q65 99 50 99Q35 99 28 72Q1 65 1 50Q1 35 28 28Q35 1 50 1",
  clover: "M50 17C76 -6 106 24 83 50C106 76 76 106 50 83C24 106 -6 76 17 50C-6 24 24 -6 50 17",
  heart: "M50 19C80 -5 112 32 86 61L63 86Q50 99 37 86L14 61C-12 32 20 -5 50 19",
  flower: "M50 16Q73 -5 79 24Q108 29 86 51Q106 78 77 78Q69 105 49 85Q22 104 22 76Q-6 68 14 48Q-4 21 24 22Q33 -4 50 16",
  teardrop: "M38 10Q50 -1 62 10C76 25 91 45 91 57A41 39 0 1 1 9 57C9 45 24 25 38 10",
  tablet: "M35 17H65A31 33 0 0 1 65 83H35A31 33 0 0 1 35 17",
  wedge: "M11 18C13 5 22 3 35 8L84 34Q107 48 84 64L34 91Q7 103 8 77Z",
  house: "M8 47Q8 40 14 34L41 9Q50 1 59 9L86 34Q92 40 92 47V79Q92 91 80 91H20Q8 91 8 79Z",
  star: "M41 10Q50 -6 59 10L68 22L83 21Q100 20 92 37L86 50L92 63Q100 80 83 79L68 78L59 90Q50 106 41 90L32 78L17 79Q0 80 8 63L14 50L8 37Q0 20 17 21L32 22Z",
  hex: "M42 5Q50 1 58 5L84 20Q92 24 92 34V66Q92 76 84 80L58 95Q50 99 42 95L16 80Q8 76 8 66V34Q8 24 16 20Z",
};

export function GlyphAvatar({ bot, size = 44, state = "idle", label, animated, motionKey, hovered, trackPointer = true }: BotAvatarProps) {
  const { shape, ink } = chooseGlyph(bot);
  const svgRef = useRef<SVGSVGElement>(null);
  const lookFrame = useRef<number | null>(null);
  const [over, setOver] = useState(false);
  useEffect(() => () => {
    if (lookFrame.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(lookFrame.current);
  }, []);
  const inspect = over || hovered;
  const streaming = useHasLiveReply(bot.busy ? bot.threadId : undefined);
  const last = bot.messages?.at(-1);
  const previous = useRef({ thread: bot.threadId, busy: bot.busy });
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    const done = previous.current.thread === bot.threadId && previous.current.busy && !bot.busy;
    previous.current = { thread: bot.threadId, busy: bot.busy };
    if (!done) { setFinished(false); return; }
    setFinished(true);
    const timer = setTimeout(() => setFinished(false), 900);
    return () => clearTimeout(timer);
  }, [bot.busy, bot.threadId]);
  const mode = bot.activity === "waiting-on-you" ? "waiting"
    : bot.busy && streaming ? "streaming"
    : bot.busy && last?.kind === "activity" ? (/search|find|lookup/i.test(last.tool?.name ?? "") ? "searching" : "working")
    : bot.busy ? "thinking"
    : finished && state !== "alerting" ? "finished" : state;
  const staticIcon = animated === false && !hovered;
  const tilted = size < 80 && !inspect;
  const eyes = mode === "sleeping" ? 5 : inspect ? 28 : 23;
  return <svg ref={svgRef} {...avatarMarks("bot", "mascot")} viewBox="0 0 100 100" width={size} height={size}
    role={label || bot.name ? "img" : undefined} aria-label={label ?? bot.name} aria-hidden={!label && !bot.name}
    className="glyph block shrink-0" data-shape={shape} data-ink={ink} data-mode={mode}
    data-static={staticIcon} data-inspect={!!inspect}
    onPointerEnter={event => { if (trackPointer && event.pointerType !== "touch") setOver(true); }}
    onPointerLeave={() => {
      setOver(false);
      if (lookFrame.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(lookFrame.current);
        lookFrame.current = null;
      }
      svgRef.current?.style.removeProperty("--glyph-x");
      svgRef.current?.style.removeProperty("--glyph-y");
    }}
    onPointerMove={event => {
      if (!trackPointer || event.pointerType !== "mouse") return;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((event.clientX - rect.left) / rect.width - .5) * 17;
      const y = ((event.clientY - rect.top) / rect.height - .5) * 14;
      if (lookFrame.current !== null) return;
      lookFrame.current = requestAnimationFrame(() => {
        lookFrame.current = null;
        svg.style.setProperty("--glyph-x", `${x.toFixed(1)}px`);
        svg.style.setProperty("--glyph-y", `${y.toFixed(1)}px`);
      });
    }}>
    <g key={shape + (motionKey ?? 0)} className="glyph-enter">
      <g className="glyph-motion">
        <g className="glyph-turn" style={{ transform: tilted ? "rotate(-19deg)" : "rotate(0deg)" }}>
          <path fill={INKS[ink]} stroke={ink === "black" ? "rgba(255,255,255,.3)" : undefined} d={paths[shape]} />
          <g className="glyph-face" fill="white" style={{ transform: tilted ? "translate(9px,-4px) skewX(5deg)" : "translate(var(--glyph-x, 0px), var(--glyph-y, 0px))" }}>
            {mode === "thinking" ? [36, 50, 64].map((x, i) =>
              <circle className="glyph-dot" key={x} cx={x} cy="50" r="4.6" style={{ animationDelay: `${i * .12}s` }} />)
              : mode === "waiting" || mode === "searching" || mode === "radar" ?
                <g className="glyph-orbit">
                  <circle cx="50" cy="50" r="14" fill="none" stroke="white" strokeWidth="4" opacity=".5"/>
                  {mode !== "waiting" && <path d="M50 50V36" stroke="white" strokeWidth="4"/>}
                  <circle cx="50" cy="36" r="5"/>
                </g>
              : mode === "finished" ? <path d="M33 52Q39 40 45 52M55 52Q61 40 67 52" stroke="white" fill="none" strokeWidth="6" strokeLinecap="round" />
              : mode === "alerting" ? <path d="M46 33H54L53 54H47ZM46 59H54V67H46Z"/>
              : <g className="glyph-blink">{[36, 54].map(x =>
                <rect key={x} x={x} y={50-eyes/2} width="10" height={eyes} rx="5" />)}</g>}
          </g>
        </g>
      </g>
    </g>
  </svg>;
}
