/**
 * Flat hero illustration: tokens ride a baggage belt through a scanner; FROGZ comes out tagged high-risk.
 * The belt loops slowly (transform only) and stands still under prefers-reduced-motion. Inside the scanner window
 * the bags show as X-ray outlines; FROGZ shows red there, which is where it gets caught.
 */
interface BagSpec {
  x: number;
  w: number;
  h: number;
  fill: string;
  side: string;
  label: string;
  round?: number;
}

const SCENE_W = 1440;
const BELT_TOP = 262;

const BAGS: BagSpec[] = [
  { x: 110, w: 124, h: 92, fill: "#5aaeff", side: "#3d8fe0", label: "SOL" },
  { x: 282, w: 150, h: 70, fill: "#ffd84a", side: "#f0c21f", label: "JUP", round: 30 },
  { x: 478, w: 104, h: 112, fill: "#c6ff3d", side: "#a6e01c", label: "BONK" },
  { x: 872, w: 136, h: 96, fill: "#ffffff", side: "#dfe9e7", label: "FROGZ" },
  { x: 1096, w: 112, h: 82, fill: "#7ee0b8", side: "#5ccb9f", label: "USDC" },
  { x: 1254, w: 132, h: 104, fill: "#1d6fd6", side: "#155cb5", label: "WIF" },
];

function Bag({ x, w, h, fill, side, label, round = 12, xray = false }: BagSpec & { xray?: boolean }) {
  const y = BELT_TOP - h;
  const handleW = Math.min(46, w * 0.42);
  const hx = x + (w - handleW) / 2;
  if (xray) {
    const ink = label === "FROGZ" ? "#ff3b6b" : "#c6ff3d";
    return (
      <g fill="none" stroke={ink} strokeWidth="3">
        <path d={`M${hx} ${y + 2}v-14a8 8 0 0 1 8-8h${handleW - 16}a8 8 0 0 1 8 8v14`} strokeLinecap="round" />
        <rect x={x + 1.5} y={y + 1.5} width={w - 3} height={h - 3} rx={round} fill={ink} fillOpacity=".14" />
        <text x={x + 23} y={y + h / 2 + 6} fontFamily="Gabarito, sans-serif" fontWeight="800" fontSize="17" fill={ink} stroke="none">{label}</text>
      </g>
    );
  }
  return (
    <g>
      <path d={`M${hx} ${y + 2}v-14a8 8 0 0 1 8-8h${handleW - 16}a8 8 0 0 1 8 8v14`} fill="none" stroke="#0b1a17" strokeWidth="6" strokeLinecap="round" />
      <rect x={x} y={y} width={w} height={h} rx={round} fill={fill} />
      <rect x={x + w - 18} y={y} width={18} height={h} rx={round > 9 ? 9 : round} fill={side} />
      <rect x={x + 14} y={y + h / 2 - 15} width={Math.max(54, label.length * 13 + 18)} height={30} rx={8} fill="#ffffff" />
      <text x={x + 23} y={y + h / 2 + 6} fontFamily="Gabarito, sans-serif" fontWeight="800" fontSize="17" fill="#0b1a17">{label}</text>
    </g>
  );
}

/** The tag FROGZ gets once it has been through the scanner. */
function RiskTag({ className }: { className: string }) {
  return (
    <g className={className}>
      <g transform="rotate(10 990 150)">
        <path d="M968 168 990 150" stroke="#0b1a17" strokeWidth="3" />
        <rect x="984" y="122" width="104" height="38" rx="8" fill="#ff3b6b" />
        <circle cx="998" cy="141" r="5" fill="#e8f5ff" />
        <text x="1010" y="147" fontFamily="Gabarito, sans-serif" fontWeight="800" fontSize="15" fill="#0b1a17">HIGH RISK</text>
      </g>
    </g>
  );
}

/**
 * One full set of bags. Two copies sit side by side (the second one screen-width to the left) and the pair
 * slides right by exactly one screen width per loop, so the motion is seamless. Copy A's FROGZ is always past
 * the scanner, so its tag always shows; copy B's FROGZ only gets its tag as it leaves the scanner.
 */
function BagSet({ late, xray = false }: { late: boolean; xray?: boolean }) {
  return (
    <g transform={late ? `translate(${-SCENE_W} 0)` : undefined}>
      {BAGS.map((bag) => <Bag key={bag.label} {...bag} xray={xray} />)}
      {!xray && <RiskTag className={late ? "risk-tag risk-tag-late" : "risk-tag"} />}
    </g>
  );
}

export default function BagScene() {
  return (
    <div className="scene-wrap">
      <svg className="scene" viewBox="0 0 1440 400" preserveAspectRatio="xMidYMax slice" role="img" aria-label="Illustration: tokens ride a baggage belt through a scanner, and FROGZ comes out with a high-risk tag.">
        {/* clouds */}
        <g fill="#ffffff">
          <path d="M120 96a26 26 0 0 1 44-18 34 34 0 0 1 62 10 22 22 0 0 1 8 42H128a22 22 0 0 1-8-34z" />
          <path d="M1180 70a22 22 0 0 1 38-14 30 30 0 0 1 54 8 19 19 0 0 1 6 36h-92a19 19 0 0 1-6-30z" />
        </g>
        {/* plane */}
        <g transform="translate(980 58) rotate(-8)">
          <rect x="0" y="10" width="96" height="16" rx="8" fill="#ffffff" />
          <path d="M34 14 58 -14h12L60 14zM34 24l24 22h12L60 24zM4 12 0 -6h10l12 18z" fill="#ffffff" />
          <circle cx="80" cy="18" r="3" fill="#0b5a43" />
        </g>
        {/* terminal windows */}
        <g>
          <rect x="-10" y="132" width="1460" height="120" fill="#e8f5ff" />
          {Array.from({ length: 13 }, (_, i) => (
            <rect key={i} x={i * 118 - 8} y="132" width="8" height="120" fill="#9fcbea" />
          ))}
          <rect x="-10" y="126" width="1460" height="10" fill="#9fcbea" />
        </g>
        {/* floor */}
        <rect x="-10" y="252" width="1460" height="160" fill="#3a9b78" />
        <path d="M-10 312H1450" stroke="#2f8a69" strokeWidth="4" strokeDasharray="60 40" />

        {/* belt: the slats run with the bags */}
        <rect x="-20" y={BELT_TOP} width="1480" height="34" rx="17" fill="#1d2b2a" />
        <rect x="-20" y={BELT_TOP} width="1480" height="10" fill="#3c4f4c" />
        <g className="belt-slats">
          {Array.from({ length: 32 }, (_, i) => (
            <rect key={i} x={i * 50 - 40} y={BELT_TOP + 14} width="4" height="14" rx="2" fill="#2f403e" />
          ))}
        </g>
        {[90, 420, 1010, 1340].map((x) => <rect key={x} x={x} y={BELT_TOP + 30} width="16" height="40" fill="#1d2b2a" />)}

        <defs>
          <clipPath id="scan-window"><rect x="648" y="150" width="144" height="146" rx="14" /></clipPath>
        </defs>

        {/* bags; the scanner frame hides them, its window shows them as X-ray outlines */}
        <g className="belt-bags">
          <BagSet late={false} />
          <BagSet late />
        </g>

        {/* scanner */}
        <g>
          <rect x="622" y="120" width="196" height="176" rx="26" fill="#0b5a43" />
          <rect x="648" y="150" width="144" height="146" rx="14" fill="#123a31" />
          <g clipPath="url(#scan-window)">
            <g className="belt-bags">
              <BagSet late={false} xray />
              <BagSet late xray />
            </g>
          </g>
          <rect x="648" y="150" width="144" height="146" rx="14" fill="none" stroke="#c6ff3d" strokeWidth="3" strokeDasharray="10 8" />
          <rect x="664" y="96" width="112" height="36" rx="18" fill="#ffffff" />
          <text x="720" y="120" textAnchor="middle" fontFamily="Gabarito, sans-serif" fontWeight="800" fontSize="18" fill="#0b5a43">CHECK</text>
        </g>

        {/* cloud edge into the white page */}
        <path
          fill="#ffffff"
          d="M-10 400V372c30-26 70-26 96-4 22-24 66-26 92 0 26-22 70-20 92 4 28-24 72-22 96 0 24-26 70-26 94 0 26-22 70-22 94 2 26-24 70-24 94 0 26-26 72-24 96 0 24-22 66-22 92 2 28-26 72-24 96-2 24-24 70-24 94 0 26-24 70-22 94 2 26-26 72-26 96 0 24-22 68-22 92 2 28-24 72-24 98 0L1450 372V400z"
        />
      </svg>
    </div>
  );
}
