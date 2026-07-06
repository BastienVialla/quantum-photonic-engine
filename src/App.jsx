import { useState, useRef, useEffect } from "react";

// ============================================================
// QUANTUM ENGINE — Pure functions
// ============================================================

const INITIAL_STATE = () => new Float64Array([1, 0, 0, 0, 0, 0, 0, 0]);

const cmulR = (ar, ai, br, bi) => ar * br - ai * bi;
const cmulI = (ar, ai, br, bi) => ar * bi + ai * br;

function applySingleQubit(sv, qubit, gate) {
  const out = new Float64Array(sv);
  const { a, b, c, d } = gate;
  const pairs = qubit === 0 ? [[0,2],[1,3]] : [[0,1],[2,3]];
  for (const [i0, i1] of pairs) {
    const r0 = sv[i0*2], im0 = sv[i0*2+1];
    const r1 = sv[i1*2], im1 = sv[i1*2+1];
    out[i0*2]   = cmulR(a[0],a[1],r0,im0) + cmulR(b[0],b[1],r1,im1);
    out[i0*2+1] = cmulI(a[0],a[1],r0,im0) + cmulI(b[0],b[1],r1,im1);
    out[i1*2]   = cmulR(c[0],c[1],r0,im0) + cmulR(d[0],d[1],r1,im1);
    out[i1*2+1] = cmulI(c[0],c[1],r0,im0) + cmulI(d[0],d[1],r1,im1);
  }
  return out;
}

const s2 = 1 / Math.SQRT2;
const gateH = (q, sv) => applySingleQubit(sv, q, { a:[s2,0], b:[s2,0], c:[s2,0], d:[-s2,0] });
const gateX = (q, sv) => applySingleQubit(sv, q, { a:[0,0],  b:[1,0],  c:[1,0],  d:[0,0]  });
function gateCZ(sv) { const o = new Float64Array(sv); o[6]=-sv[6]; o[7]=-sv[7]; return o; }

function applyOracle(sv, target) {
  const out = new Float64Array(sv);
  out[target*2] = -sv[target*2];
  out[target*2+1] = -sv[target*2+1];
  return out;
}

// The wave-plate sequence H·X·CZ·X·H implements −D, i.e. the textbook
// diffuser D = 2|s⟩⟨s|−I times an overall −1. That global −1 is physically
// unobservable (it changes no probability and no relative phase), but it
// would make the final 100% orb display as "negative", confusing the story.
// We strip it in the last sub-gate so displayed phases match the textbook.
const negateAll = sv => { const o = new Float64Array(8); for (let i=0;i<8;i++) o[i] = -sv[i]; return o; };

// The diffuser decomposed into its 5 physical sub-gates,
// used both for the instant version and the slow-motion playback.
const DIFFUSER_OPS = [
  { label:'H⊗H', fn: s => gateH(1, gateH(0, s)) },
  { label:'X⊗X', fn: s => gateX(1, gateX(0, s)) },
  { label:'CZ',  fn: s => gateCZ(s) },
  { label:'X⊗X', fn: s => gateX(1, gateX(0, s)) },
  { label:'H⊗H', fn: s => negateAll(gateH(1, gateH(0, s))) },
];

function applyDiffuser(sv) {
  return DIFFUSER_OPS.reduce((s, op) => op.fn(s), sv);
}

function applyInitialH(sv) { return gateH(1, gateH(0, sv)); }

function measureSV(sv) {
  const probs = [0,1,2,3].map(i => sv[i*2]**2 + sv[i*2+1]**2);
  let r = Math.random(), acc = 0;
  for (let i = 0; i < 4; i++) { acc += probs[i]; if (r <= acc) return i; }
  return 3;
}

// Post-measurement state: the wave function has collapsed to a basis state.
function collapsedSV(result) {
  const out = new Float64Array(8);
  out[result*2] = 1;
  return out;
}

// 2-qubit entanglement test (concurrence-style):
// the state a00|00⟩+a01|01⟩+a10|10⟩+a11|11⟩ is a product state
// iff a00·a11 − a01·a10 = 0. Computed on the actual state, so the
// ENTANGLED badge appears at the Oracle and vanishes after the Diffuser.
function isEntangledSV(sv) {
  const re = cmulR(sv[0],sv[1],sv[6],sv[7]) - cmulR(sv[2],sv[3],sv[4],sv[5]);
  const im = cmulI(sv[0],sv[1],sv[6],sv[7]) - cmulI(sv[2],sv[3],sv[4],sv[5]);
  return Math.hypot(re, im) > 1e-6;
}

// ============================================================
// PROJECTION
// ============================================================

// Robust amplitude sign. The previous version used atan2(im, re) < -0.1,
// which classifies a flipped real amplitude (re = −0.5, im = +0 → atan2 = +π)
// as POSITIVE — it only worked because applyOracle happened to produce an
// IEEE negative zero in the imaginary part. For this real-amplitude circuit
// the sign of the real part is the honest, refactor-proof test.
const signOf = re => (re < -1e-9 ? -1 : 1);

function project(sv) {
  const probs = [0,1,2,3].map(i => sv[i*2]**2 + sv[i*2+1]**2);
  const pQ0_0 = probs[0]+probs[1], pQ0_1 = probs[2]+probs[3];
  const pQ1_0 = probs[0]+probs[2], pQ1_1 = probs[1]+probs[3];

  const axis = (p0, p1, sign) => {
    if (p0 > 0.9) return 'horizontal';
    if (p1 > 0.9) return 'vertical';
    if (Math.abs(p0 - 0.5) < 0.15) return sign > 0 ? 'diagonal_up' : 'diagonal_down';
    return 'mixed';
  };

  // Sign of the dominant amplitude consistent with each qubit's dominant value.
  const q0sign = pQ0_0 >= pQ0_1
    ? (probs[0] >= probs[1] ? signOf(sv[0]) : signOf(sv[2]))
    : (probs[2] >= probs[3] ? signOf(sv[4]) : signOf(sv[6]));
  const q1sign = pQ1_0 >= pQ1_1
    ? (probs[0] >= probs[2] ? signOf(sv[0]) : signOf(sv[4]))
    : (probs[1] >= probs[3] ? signOf(sv[2]) : signOf(sv[6]));

  const entangled = isEntangledSV(sv);

  return {
    entangled,
    tokens: [
      { axis: axis(pQ0_0,pQ0_1,q0sign), phase: q0sign < 0 ? 'magenta' : 'cyan', entangled },
      { axis: axis(pQ1_0,pQ1_1,q1sign), phase: q1sign < 0 ? 'magenta' : 'cyan', entangled },
    ],
    halos: [0,1,2,3].map(i => {
      const sign = signOf(sv[i*2]);
      return {
        label: ['|00⟩','|01⟩','|10⟩','|11⟩'][i],
        prob: probs[i],
        phase: sign < 0 ? 'magenta' : 'cyan',
        sign,
      };
    }),
  };
}

// ============================================================
// STEP EXPLANATIONS
// ============================================================
const EXPLANATIONS = {
  init: {
    title: 'Initial State — |00⟩', color: '#888',
    hardware: 'Two photons enter the circuit, both polarized horizontally.',
    what: 'Both qubits start in a definite classical state: qubit 0 = 0, qubit 1 = 0. The polarization arrows point horizontal (↔), tokens glow cyan — positive phase.',
    next: 'Press ② H-GATES to fire each photon through a 50/50 beam splitter.',
  },
  sup: {
    title: 'Superposition — H⊗H', color: '#00f5ff',
    hardware: 'Each photon passes through a half-wave plate angled at 22.5°, physically equivalent to a 50/50 beam splitter.',
    what: 'The H-gate puts each qubit into an equal superposition of |0⟩ and |1⟩. Arrows rotate to diagonal (↗), and all four basis states glow at equal 25%. Every halo shows a + sign — all phases are identical and positive. The photon is simultaneously in both paths.',
    next: 'Try ⑤ MEASURE now to see a random result — then INIT and run again to see why the Oracle and Diffuser are needed.',
  },
  oracle: {
    title: 'Oracle — Phase Flip', color: '#ff00cc',
    hardware: 'A target-dependent arrangement of wave plates and a two-photon CZ interaction applies a π phase shift only to the marked combination.',
    what: 'The oracle flips the phase of the target state from +1 to −1. One halo turns magenta and its badge flips from + to −, becoming a hollow ring. Critically, all orb sizes stay equal at 25% — the answer is hidden in the phase, invisible to direct measurement. The two photons are now genuinely entangled (the badge between the tokens is computed from the state, not the step).',
    next: 'Notice: you can still MEASURE now — you\'ll get a random result because the phase tag is invisible. Press ④ DIFFUSER to make it visible.',
  },
  oracleAgain: {
    title: 'Oracle — Second Iteration', color: '#ff00cc',
    hardware: 'The same target-dependent phase-flip arrangement, applied a second time.',
    what: 'You are starting a second Grover iteration. The oracle flips the target\'s phase again: the big solid orb becomes a big hollow ring. Its probability is still 100% — the flip is once again invisible to measurement.',
    next: 'Press ④ DIFFUSER to complete the second iteration — and watch what "inverting about the mean" does when the target already dominates.',
  },
  diffuser: {
    title: 'Diffuser — Amplitude Amplification', color: '#ffaa00',
    hardware: 'A sequence of wave plates and a CZ interaction: H⊗H · X⊗X · CZ · X⊗X · H⊗H. (In real photonic hardware, two-photon gates like CZ rely on interference between photons and are probabilistic — they only "herald" success some of the time.)',
    what: 'The diffuser "inverts about the mean": it converts the magenta phase tag into a real probability boost. The target halo swells to 100% while the others vanish. For a 2-qubit system, one Grover iteration is not just optimal — it is exact. Notice the ENTANGLED badge is gone: the final state is a plain basis state, so the entanglement created by the Oracle has been consumed.',
    next: 'Press ⑤ MEASURE to read the result — or press ③ ORACLE again to start a second iteration and discover why more is not better.',
  },
  diffuserOver: {
    title: 'Diffuser — Overshoot', color: '#ffaa00',
    hardware: 'The same H⊗H · X⊗X · CZ · X⊗X · H⊗H sequence as before.',
    what: 'Inversion about the mean has now rotated the state PAST the target: the big orb shrank back and the probabilities are spread out again. Grover\'s algorithm is a rotation in state space, not a ratchet — each iteration turns by a fixed angle, and turning too far moves you away from the answer. The optimal count is ≈ (π/4)·√N iterations; here that is exactly 1.',
    next: 'Press ⑤ MEASURE to confirm the result is random again, or keep iterating — the probability cycles back up every few turns.',
  },
  measuring: {
    title: 'Measuring — Wave Function Collapse', color: '#ffaa00',
    hardware: 'The photons enter a polarizing beam splitter (PBS), routing horizontal photons straight and vertical ones at 90°.',
    what: 'The superposition is forced to resolve. The arrow wobbles — the outcome is genuinely undecided until this moment. Then it snaps: the photon chooses a path, the superposition is destroyed, and a classical bit is born.',
    next: null,
  },
  measured: {
    title: 'Result — Classical Bits', color: '#00ff88',
    hardware: 'Single-photon detectors click at the end of each PBS path, registering a definite 0 or 1.',
    what: 'Circular quantum tokens have morphed into square classical bits, and the state vector has collapsed to a single basis state — open the STATE VECTOR panel to see it. At this 4-item scale, one full Grover iteration finds the target with CERTAINTY: 100% of full runs succeed. The randomness you can collect in the history comes only from measuring early, or from over-iterating.',
    next: 'Press ① INIT to reset. Three experiments: measure early (random), run one full iteration (certain), run two iterations (overshoot — random again).',
  },
};

// ============================================================
// STYLE CONSTANTS
// ============================================================
const AXIS_ANGLES = { horizontal:0, vertical:90, diagonal_up:45, diagonal_down:-45, mixed:22 };
const CLR = {
  cyan:    { primary:'#00f5ff', glow:'rgba(0,245,255,0.22)',  dim:'rgba(0,245,255,0.07)'  },
  magenta: { primary:'#ff00cc', glow:'rgba(255,0,204,0.22)',  dim:'rgba(255,0,204,0.07)'  },
};
const TARGETS = [
  { label:'|00⟩', bits:[0,0] },
  { label:'|01⟩', bits:[0,1] },
  { label:'|10⟩', bits:[1,0] },
  { label:'|11⟩', bits:[1,1] },
];
const RUN_KIND_CLR = {
  full:  { hit:'#00ff88', miss:'#ff6422' },
  early: '#777',
  over:  '#ffaa00',
};

// ============================================================
// EXPLANATION PANEL
// ============================================================
function ExplanationPanel({ step, iterCount }) {
  let key = step;
  if (step === 'oracle'   && iterCount >= 1) key = 'oracleAgain';
  if (step === 'diffuser' && iterCount >= 2) key = 'diffuserOver';
  const info = EXPLANATIONS[key] ?? EXPLANATIONS.init;
  return (
    <div style={{
      borderRadius:12, overflow:'hidden',
      border:`1px solid ${info.color}33`,
      background:`${info.color}08`,
      transition:'border-color 0.4s, background 0.4s',
    }}>
      <div style={{
        padding:'10px 14px', borderBottom:`1px solid ${info.color}22`,
        background:`${info.color}10`, display:'flex', alignItems:'center', gap:8,
      }}>
        <div style={{ width:8, height:8, borderRadius:'50%', background:info.color, boxShadow:`0 0 8px ${info.color}`, flexShrink:0 }}/>
        <div style={{ fontSize:11, fontWeight:'bold', color:info.color, letterSpacing:1 }}>{info.title}</div>
      </div>
      <div style={{ padding:'12px 14px', display:'flex', flexDirection:'column', gap:10 }}>
        <div>
          <div style={{ fontSize:9, color:'#555', letterSpacing:2, marginBottom:4 }}>HARDWARE</div>
          <div style={{ fontSize:11, color:'#888', lineHeight:1.6 }}>{info.hardware}</div>
        </div>
        <div style={{ height:1, background:'rgba(255,255,255,0.05)' }}/>
        <div>
          <div style={{ fontSize:9, color:'#555', letterSpacing:2, marginBottom:4 }}>WHAT'S HAPPENING</div>
          <div style={{ fontSize:11, color:'#aaa', lineHeight:1.6 }}>{info.what}</div>
        </div>
        {info.next && (
          <>
            <div style={{ height:1, background:'rgba(255,255,255,0.05)' }}/>
            <div style={{ fontSize:10, color:'#555', lineHeight:1.5, fontStyle:'italic' }}>↳ {info.next}</div>
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================
// TOKEN
// ============================================================
function Token({ token, qubitIdx, isMeasured, measuredBit, isWobbling }) {
  const angle = AXIS_ANGLES[token?.axis ?? 'horizontal'];
  const clr   = CLR[token?.phase ?? 'cyan'];
  const isEnt = token?.entangled && !isMeasured;
  const isSup = !isEnt && (token?.axis?.startsWith('diagonal') || token?.axis === 'mixed');
  const stateLabel = isMeasured
    ? `classic: ${measuredBit}`
    : isEnt ? 'no own state'
    : token?.axis === 'horizontal' ? '|0⟩'
    : token?.axis === 'vertical'   ? '|1⟩' : '|ψ⟩';

  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:8, fontFamily:'monospace' }}>
      <div style={{ fontSize:10, color:'#555', letterSpacing:2 }}>QUBIT {qubitIdx}</div>
      <div style={{ position:'relative', width:80, height:80 }}>
        {!isMeasured && (
          <div style={{ position:'absolute', inset:-5, borderRadius:'50%', background:clr.glow, opacity: isEnt ? 0.45 : 1, transition:'background 0.4s, opacity 0.4s' }}/>
        )}
        <div style={{
          position:'absolute', inset:0,
          borderRadius: isMeasured ? 10 : '50%',
          background: isMeasured ? (measuredBit===0 ? 'rgba(0,255,136,0.07)' : 'rgba(255,100,34,0.07)') : 'rgba(5,5,20,0.92)',
          border:`2px ${isEnt ? 'dashed' : 'solid'} ${isMeasured ? (measuredBit===0 ? '#00ff88' : '#ff6422') : clr.primary}`,
          display:'flex', alignItems:'center', justifyContent:'center',
          transition:'border-radius 0.4s cubic-bezier(0.34,1.56,0.64,1), border-color 0.3s',
          overflow:'hidden',
        }}>
          {isMeasured ? (
            <span style={{ fontSize:30, fontWeight:'bold', color: measuredBit===0 ? '#00ff88' : '#ff6422' }}>{measuredBit}</span>
          ) : isEnt && !isWobbling ? (
            // Entangled: an individual qubit has NO definite polarization of
            // its own — show two faint crossed bars instead of one direction.
            // The truth lives in the joint state (the halo grid).
            <div style={{ position:'relative', width:52, height:52 }}>
              {[45,-45].map(a => (
                <div key={a} style={{
                  position:'absolute', top:24, left:0, width:52, height:4,
                  background:`linear-gradient(90deg,transparent,${clr.primary},transparent)`,
                  opacity:0.35, transform:`rotate(${a}deg)`,
                  transition:'transform 0.45s ease',
                }}/>
              ))}
            </div>
          ) : (
            <div style={{
              width:52, height:4,
              background:`linear-gradient(90deg,transparent,${clr.primary},transparent)`,
              boxShadow:`0 0 10px ${clr.primary}`,
              transform:`rotate(${angle}deg)`,
              transition: isWobbling ? 'none' : 'transform 0.45s cubic-bezier(0.34,1.56,0.64,1)',
              animation: isWobbling ? 'wobble 0.18s ease-in-out infinite' : 'none',
            }}/>
          )}
        </div>
        {(isSup || isEnt) && !isMeasured && (
          <div style={{
            position:'absolute', top:-2, right:-2, width:16, height:16, borderRadius:'50%',
            background:clr.primary, color:'#000', fontSize:9, fontWeight:'bold',
            display:'flex', alignItems:'center', justifyContent:'center',
          }}>ψ</div>
        )}
      </div>
      <div style={{ fontSize:11, color: isMeasured ? '#555' : isEnt ? '#888' : clr.primary, letterSpacing:1, transition:'color 0.3s' }}>
        {stateLabel}
      </div>
    </div>
  );
}

// ============================================================
// HALO GRID — with phase encoding and diff overlay
// ============================================================
function HaloGrid({ halos, prevHalos, showDiff, show }) {
  if (!show) return null;
  const maxP = Math.max(...halos.map(h => h.prob), 0.001);

  return (
    <div>
      {/* Legend */}
      <div style={{
        fontSize:9, color:'#555', letterSpacing:1, marginBottom:6,
        display:'flex', flexWrap:'wrap', alignItems:'center', gap:10,
      }}>
        <span style={{ letterSpacing:2 }}>PHASE LEGEND</span>
        <span style={{ display:'flex', alignItems:'center', gap:4 }}>
          <span style={{
            display:'inline-block', width:12, height:12, borderRadius:'50%',
            background:'rgba(0,245,255,0.3)', border:'2px solid #00f5ff',
          }}/>
          <span style={{ color:'#00f5ff' }}>+ positive</span>
        </span>
        <span style={{ display:'flex', alignItems:'center', gap:4 }}>
          <span style={{
            display:'inline-block', width:12, height:12, borderRadius:'50%',
            background:'transparent', border:'2px dashed #ff00cc',
          }}/>
          <span style={{ color:'#ff00cc' }}>− negative</span>
        </span>
        {showDiff && prevHalos && (
          <span style={{ display:'flex', alignItems:'center', gap:4 }}>
            <span style={{
              display:'inline-block', width:12, height:12, borderRadius:'50%',
              background:'transparent', border:'1px dashed #555',
            }}/>
            <span>ghost = before last gate</span>
          </span>
        )}
      </div>

      <div style={{
        display:'grid', gridTemplateColumns:'1fr 1fr', gap:8,
        padding:12, borderRadius:12,
        background:'rgba(255,255,255,0.015)',
        border:'1px solid rgba(255,255,255,0.07)',
      }}>
        {halos.map((h, i) => {
          const sc  = h.prob / maxP;
          const clr = CLR[h.phase];
          const dom = sc > 0.7 && h.prob > 0.1;
          const sz  = 14 + 30 * sc;
          const isNeg = h.sign === -1;

          const prev       = prevHalos?.[i];
          const prevSc     = prev ? prev.prob / Math.max(...(prevHalos.map(x => x.prob)), 0.001) : null;
          const prevSz     = prevSc !== null ? 14 + 30 * prevSc : null;
          const delta      = prev ? h.prob - prev.prob : 0;
          const showDelta  = showDiff && prev && Math.abs(delta) > 0.01;
          const phaseFlip  = showDiff && prev && prev.sign !== h.sign;

          return (
            <div key={i} style={{
              display:'flex', flexDirection:'column', alignItems:'center', gap:5, padding:'10px 8px',
              borderRadius:8, transition:'all 0.5s ease', position:'relative',
              border:`1px solid ${dom ? clr.primary : 'rgba(255,255,255,0.05)'}`,
              background: dom ? clr.dim : 'transparent',
            }}>

              {/* Orb stack */}
              <div style={{
                position:'relative', display:'flex',
                alignItems:'center', justifyContent:'center',
                width:44+30, height:44+30,
              }}>
                {/* Ghost (diff overlay) — persists until the next gate */}
                {showDiff && prevSz !== null && (
                  <div style={{
                    position:'absolute',
                    width:prevSz, height:prevSz, borderRadius:'50%',
                    border:`1px dashed rgba(255,255,255,0.25)`,
                    opacity:0.4, pointerEvents:'none',
                    transition:'all 0.5s ease',
                  }}/>
                )}

                {/* Main orb: solid = positive, hollow = negative */}
                <div style={{
                  position:'relative', zIndex:1,
                  width:sz, height:sz, borderRadius:'50%',
                  background: isNeg ? 'transparent' : clr.glow,
                  border: isNeg
                    ? `2px dashed ${clr.primary}`
                    : `2px solid ${clr.primary}`,
                  boxShadow: dom
                    ? (isNeg ? `0 0 12px ${clr.primary}88, inset 0 0 8px ${clr.primary}22`
                             : `0 0 20px ${clr.primary}`)
                    : 'none',
                  transition:'all 0.5s ease',
                  display:'flex', alignItems:'center', justifyContent:'center',
                }}>
                  {/* +/− badge in orb centre — only show when orb is large enough */}
                  {sz > 20 && (
                    <span style={{
                      fontSize: Math.max(9, sz * 0.35),
                      fontWeight:'bold',
                      color: isNeg ? clr.primary : `${clr.primary}cc`,
                      lineHeight:1,
                      userSelect:'none',
                      transition:'all 0.4s ease',
                      textShadow: isNeg ? `0 0 6px ${clr.primary}` : 'none',
                    }}>
                      {isNeg ? '−' : '+'}
                    </span>
                  )}
                </div>
              </div>

              {/* Label */}
              <div style={{ fontSize:11, color:clr.primary, fontFamily:'monospace' }}>{h.label}</div>

              {/* Probability + delta */}
              <div style={{ display:'flex', alignItems:'center', gap:4 }}>
                <span style={{ fontSize:10, color:'#555' }}>{(h.prob * 100).toFixed(1)}%</span>
                {showDelta && (
                  <span style={{
                    fontSize:9, fontWeight:'bold', fontFamily:'monospace',
                    color: delta > 0 ? '#00ff88' : '#ff4444',
                    animation:'fadeUp 0.3s ease',
                  }}>
                    {delta > 0 ? '▲' : '▼'}{Math.abs(delta * 100).toFixed(1)}
                  </span>
                )}
              </div>

              {/* Phase flip label */}
              {phaseFlip && (
                <div style={{
                  fontSize:9, color:'#ffaa00', letterSpacing:1,
                  animation:'fadeUp 0.3s ease',
                }}>
                  phase flipped
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// STEP BUTTON
// ============================================================
function StepBtn({ label, sub, color, disabled, onClick }) {
  const [hov, setHov] = useState(false);
  return (
    <button onClick={onClick} disabled={disabled}
      onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
      style={{
        width:'100%', padding:'10px 14px', textAlign:'left',
        background: disabled ? 'rgba(255,255,255,0.02)' : hov ? `${color}22` : `${color}0d`,
        border:`1px solid ${disabled ? 'rgba(255,255,255,0.06)' : hov ? color : `${color}55`}`,
        borderRadius:8, cursor: disabled ? 'not-allowed' : 'pointer',
        color: disabled ? '#333' : color,
        fontFamily:'monospace', fontSize:12, letterSpacing:1,
        transition:'all 0.15s',
      }}>
      <div style={{ fontWeight:'bold' }}>{label}</div>
      {sub && <div style={{ fontSize:10, opacity:.65, marginTop:2 }}>{sub}</div>}
    </button>
  );
}

// ============================================================
// MAIN APP
// ============================================================
export default function App() {
  const [sv,          setSv]         = useState(() => INITIAL_STATE());
  const [step,        setStep]       = useState('init');
  const [target,      setTarget]     = useState(1);
  const [measured,    setMeasured]   = useState(null);
  const [isWobbling,  setIsWobbling] = useState(false);
  const [showHalos,   setShowHalos]  = useState(false);
  const [iterCount,   setIterCount]  = useState(0);
  // History entries: { r: resultIndex, kind: 'early-sup' | 'early-oracle' | 'full' | 'over' }
  const [history,     setHistory]    = useState([]);
  // Circuit stage at the moment MEASURE was pressed: 'sup' | 'oracle' | 'diffuser'
  const [measureStage, setMeasureStage] = useState(null);
  // Target probability captured at the instant of measurement (for honest messaging)
  const [probAtMeasure, setProbAtMeasure] = useState(null);
  const [itersAtMeasure, setItersAtMeasure] = useState(0);
  // Slow-motion diffuser
  const [slowDiffuser, setSlowDiffuser] = useState(false);
  const [diffStage,    setDiffStage]    = useState(null); // 0..4 while playing
  const [busy,         setBusy]         = useState(false);

  // Undo stack: each entry = { sv, step, showHalos, iterCount }
  const [undoStack,   setUndoStack]  = useState([]);

  // Diff view: previous halos shown as a ghost until the next gate
  const [prevHalos,   setPrevHalos]  = useState(null);
  const [showDiff,    setShowDiff]   = useState(false);
  const timersRef = useRef([]);

  const proj        = project(sv);
  const measBits    = measured !== null ? TARGETS[measured].bits : [null, null];
  const targetLabel = TARGETS[target].label;
  const fullRuns    = history.filter(h => h.kind === 'full');
  const fullHits    = fullRuns.filter(h => h.r === target).length;
  const successRate = fullRuns.length > 0 ? Math.round(fullHits / fullRuns.length * 100) : null;
  const stepOrder   = ['init','sup','oracle','diffuser'];
  // During/after measurement, show the circuit progress as it was when
  // MEASURE was pressed (an early measurement must NOT light up gates
  // that never ran).
  const progressStep = ['measuring','measured'].includes(step) ? (measureStage ?? 'init') : step;
  const stepIdx     = stepOrder.indexOf(progressStep);
  const correctAnswer = measured === target;
  const canUndo     = undoStack.length > 0 && !busy && !['measuring','measured'].includes(step);

  useEffect(() => () => { timersRef.current.forEach(clearTimeout); }, []);

  function later(ms, fn) { timersRef.current.push(setTimeout(fn, ms)); }
  function clearTimers() { timersRef.current.forEach(clearTimeout); timersRef.current = []; }

  // ── Snapshot helpers ──
  function snapshot() {
    return { sv: new Float64Array(sv), step, showHalos, iterCount };
  }

  function triggerDiff(currentSv) {
    // Save the current halos as the "before" ghost; it stays visible
    // until the next gate replaces it (no auto-hide timer).
    setPrevHalos(project(currentSv).halos);
    setShowDiff(true);
  }

  // ── Gate actions ──
  function doReset() {
    clearTimers();
    setSv(INITIAL_STATE());
    setStep('init');
    setMeasured(null);
    setIsWobbling(false);
    setShowHalos(false);
    setIterCount(0);
    setUndoStack([]);
    setPrevHalos(null);
    setShowDiff(false);
    setMeasureStage(null);
    setProbAtMeasure(null);
    setItersAtMeasure(0);
    setDiffStage(null);
    setBusy(false);
  }

  function doSuperposition() {
    setUndoStack(s => [...s, snapshot()]);
    triggerDiff(sv);
    setSv(prev => applyInitialH(prev));
    setStep('sup');
    setShowHalos(true);
  }

  function doOracle() {
    setUndoStack(s => [...s, snapshot()]);
    triggerDiff(sv);
    setSv(prev => applyOracle(prev, target));
    setStep('oracle');
  }

  function doDiffuser() {
    setUndoStack(s => [...s, snapshot()]);

    if (!slowDiffuser) {
      triggerDiff(sv);
      setSv(prev => applyDiffuser(prev));
      setStep('diffuser');
      setIterCount(c => c + 1);
      return;
    }

    // Slow motion: play the 5 physical sub-gates one by one,
    // updating the ghost overlay at each sub-step.
    setBusy(true);
    let cur = sv;
    const frames = DIFFUSER_OPS.map(op => {
      const before = cur;
      cur = op.fn(cur);
      return { label: op.label, before, after: cur };
    });
    frames.forEach((f, i) => {
      later(300 + i * 950, () => {
        setPrevHalos(project(f.before).halos);
        setShowDiff(true);
        setSv(f.after);
        setDiffStage(i);
        if (i === frames.length - 1) {
          setStep('diffuser');
          setIterCount(c => c + 1);
          setBusy(false);
          later(1400, () => setDiffStage(null));
        }
      });
    });
  }

  function doMeasure() {
    const stage = step;                       // 'sup' | 'oracle' | 'diffuser'
    const pTarget = sv[target*2]**2 + sv[target*2+1]**2;
    setMeasureStage(stage);
    setProbAtMeasure(pTarget);
    setItersAtMeasure(iterCount);
    setPrevHalos(null);
    setShowDiff(false);
    setIsWobbling(true);
    setStep('measuring');
    later(1300, () => {
      setSv(prev => {
        const result = measureSV(prev);
        const kind = stage === 'sup' ? 'early-sup'
                   : stage === 'oracle' ? 'early-oracle'
                   : iterCount >= 2 ? 'over' : 'full';
        setMeasured(result);
        setHistory(h => [...h, { r: result, kind }]);
        setIsWobbling(false);
        setStep('measured');
        // Collapse: after measurement the wave function IS the basis state.
        return collapsedSV(result);
      });
    });
  }

  function doUndo() {
    if (undoStack.length === 0) return;
    clearTimers();
    const top = undoStack[undoStack.length - 1];
    setSv(new Float64Array(top.sv));
    setStep(top.step);
    setShowHalos(top.showHalos);
    setIterCount(top.iterCount);
    setUndoStack(s => s.slice(0, -1));
    setMeasured(null);
    setPrevHalos(null);
    setShowDiff(false);
    setDiffStage(null);
    setBusy(false);
  }

  // Button enabling
  const canH        = !busy && step === 'init';
  const canOracle   = !busy && (step === 'sup' || step === 'diffuser');
  const canDiffuser = !busy && step === 'oracle';
  const canMeasure  = !busy && ['sup','oracle','diffuser'].includes(step);
  const oracleSub   = step === 'diffuser' ? `Mark ${targetLabel} again (iteration ${iterCount+1})` : `Mark ${targetLabel}`;

  return (
    <div style={{
      minHeight:'100vh', background:'#06060f', color:'#ddd',
      fontFamily:'monospace', padding:24,
      display:'flex', flexDirection:'column', alignItems:'center', gap:24,
    }}>
      <style>{`
        @keyframes wobble { 0%{transform:rotate(-45deg)} 50%{transform:rotate(45deg)} 100%{transform:rotate(-45deg)} }
        @keyframes snapIn { 0%{transform:scale(1.3)} 100%{transform:scale(1)} }
        @keyframes fadeUp { from{opacity:0;transform:translateY(4px)} to{opacity:1;transform:none} }
        @keyframes blink  { 0%,100%{opacity:1} 50%{opacity:.35} }
        .qgrid { display:grid; grid-template-columns:220px 1fr; gap:20px; width:100%; max-width:680px; }
        @media (max-width:580px) { .qgrid { grid-template-columns:1fr; } }
        @media (prefers-reduced-motion: reduce) {
          * { animation:none !important; transition:none !important; }
        }
      `}</style>

      {/* Header */}
      <div style={{ textAlign:'center', animation:'fadeUp .5s ease' }}>
        <div style={{ fontSize:10, letterSpacing:4, color:'#00f5ff', marginBottom:4 }}>PHOTONIC QUBIT SIMULATOR</div>
        <h1 style={{
          margin:0, fontSize:22, fontWeight:'bold', letterSpacing:2,
          background:'linear-gradient(130deg,#00f5ff,#ff00cc)',
          WebkitBackgroundClip:'text', WebkitTextFillColor:'transparent',
        }}>Grover's Algorithm</h1>
        <div style={{ fontSize:10, color:'#444', marginTop:4 }}>2-qubit · polarization encoding · photonic hardware</div>
      </div>

      <div className="qgrid">

        {/* ── LEFT ── */}
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>

          {/* Target selector */}
          <div style={{ padding:12, borderRadius:10, background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ fontSize:10, color:'#555', letterSpacing:2, marginBottom:8 }}>TARGET STATE</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:6 }}>
              {TARGETS.map((t,i) => (
                <button key={i} onClick={() => step==='init' && setTarget(i)} style={{
                  padding:'6px 4px', borderRadius:6, fontFamily:'monospace', fontSize:12,
                  cursor: step==='init' ? 'pointer' : 'not-allowed',
                  background: target===i ? 'rgba(255,0,204,0.12)' : 'transparent',
                  border:`1px solid ${target===i ? '#ff00cc' : 'rgba(255,255,255,0.08)'}`,
                  color: target===i ? '#ff00cc' : '#555',
                  transition:'all 0.2s',
                }}>{t.label}</button>
              ))}
            </div>
            <div style={{ fontSize:10, color:'#444', marginTop:6, textAlign:'center' }}>Oracle will mark {targetLabel}</div>
          </div>

          {/* Step buttons */}
          <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
            <StepBtn label="① INIT"     sub="Reset to |00⟩"        color="#888"    disabled={busy} onClick={doReset} />
            <StepBtn label="② H-GATES"  sub="Create superposition"  color="#00f5ff" disabled={!canH}        onClick={doSuperposition} />
            <StepBtn label="③ ORACLE"   sub={oracleSub}             color="#ff00cc" disabled={!canOracle}   onClick={doOracle} />
            <StepBtn label="④ DIFFUSER" sub="Amplify probability"   color="#ffaa00" disabled={!canDiffuser} onClick={doDiffuser} />
            <StepBtn label="⑤ MEASURE"  sub="Collapse to classical" color="#00ff88" disabled={!canMeasure}  onClick={doMeasure} />
          </div>

          {/* Slow-motion toggle */}
          <label style={{
            display:'flex', alignItems:'center', gap:8, padding:'8px 12px',
            borderRadius:8, cursor:'pointer', fontSize:10, letterSpacing:1,
            background:'rgba(255,170,0,0.04)', border:'1px solid rgba(255,170,0,0.18)',
            color: slowDiffuser ? '#ffaa00' : '#666',
            transition:'color 0.2s',
          }}>
            <input
              type="checkbox"
              checked={slowDiffuser}
              onChange={e => setSlowDiffuser(e.target.checked)}
              style={{ accentColor:'#ffaa00' }}
            />
            <span>
              <span style={{ fontWeight:'bold' }}>SLOW-MOTION DIFFUSER</span>
              <span style={{ display:'block', fontSize:9, opacity:.65, marginTop:1 }}>
                play the 5 sub-gates: H⊗H · X⊗X · CZ · X⊗X · H⊗H
              </span>
            </span>
          </label>

          {/* Undo button */}
          <button
            onClick={doUndo}
            disabled={!canUndo}
            style={{
              width:'100%', padding:'8px 14px',
              background: canUndo ? 'rgba(255,170,0,0.06)' : 'rgba(255,255,255,0.01)',
              border:`1px solid ${canUndo ? 'rgba(255,170,0,0.35)' : 'rgba(255,255,255,0.05)'}`,
              borderRadius:8, cursor: canUndo ? 'pointer' : 'not-allowed',
              color: canUndo ? '#ffaa00' : '#2a2a2a',
              fontFamily:'monospace', fontSize:11, letterSpacing:1,
              transition:'all 0.2s',
              display:'flex', alignItems:'center', gap:8,
            }}
          >
            <span style={{ fontSize:14 }}>↩</span>
            <div style={{ textAlign:'left' }}>
              <div style={{ fontWeight:'bold' }}>UNDO LAST GATE</div>
              <div style={{ fontSize:9, opacity:.65, marginTop:1 }}>
                {canUndo ? `${undoStack.length} step${undoStack.length>1?'s':''} available` : 'nothing to undo'}
              </div>
            </div>
          </button>

          {/* Measurement history */}
          {history.length > 0 && (
            <div style={{ padding:10, borderRadius:8, fontSize:10, background:'rgba(0,255,136,0.03)', border:'1px solid rgba(0,255,136,0.12)' }}>
              <div style={{ color:'#00ff88', letterSpacing:1, marginBottom:6 }}>RUNS ({history.length})</div>
              <div style={{ color:'#666', marginBottom:6, lineHeight:1.6 }}>
                Full runs hit {targetLabel}:{' '}
                <span style={{ color:'#00ff88' }}>
                  {fullRuns.length > 0 ? `${fullHits}/${fullRuns.length} (${successRate}%)` : '—'}
                </span>
                <span style={{ display:'block', fontSize:9, color:'#555' }}>
                  <span style={{ color:'#777' }}>grey</span> = measured early ·{' '}
                  <span style={{ color:'#ffaa00' }}>amber</span> = over-iterated
                </span>
              </div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:3 }}>
                {history.slice(-24).map((run, i) => {
                  const hit = run.r === target;
                  const isFull = run.kind === 'full';
                  const isOver = run.kind === 'over';
                  const col = isFull
                    ? (hit ? RUN_KIND_CLR.full.hit : RUN_KIND_CLR.full.miss)
                    : isOver ? RUN_KIND_CLR.over : RUN_KIND_CLR.early;
                  return (
                    <span key={i} style={{
                      padding:'1px 5px', borderRadius:3, fontSize:9,
                      background: isFull && hit ? 'rgba(0,255,136,0.18)' : 'rgba(255,255,255,0.04)',
                      border: isFull ? '1px solid transparent' : `1px dashed ${col}55`,
                      color: col,
                      opacity: isFull ? 1 : 0.8,
                    }}>{TARGETS[run.r].label}</span>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── RIGHT ── */}
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>

          {/* Tokens */}
          <div style={{
            padding:24, borderRadius:14, minHeight:200,
            background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.07)',
            display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:16,
          }}>
            <div style={{ display:'flex', gap:40 }}>
              {[0,1].map(q => (
                <Token key={q} token={proj.tokens[q]} qubitIdx={q}
                  isMeasured={step==='measured'} measuredBit={measBits[q]}
                  isWobbling={isWobbling} />
              ))}
            </div>

            {/* Entanglement badge — computed from the state itself, so it
                appears at the Oracle and disappears after the Diffuser. */}
            {proj.entangled && !['measuring','measured'].includes(step) && (
              <div style={{ display:'flex', alignItems:'center', gap:8, animation:'fadeUp .4s ease' }}>
                <div style={{ height:2, width:36, background:'linear-gradient(90deg,transparent,#ff00cc)', boxShadow:'0 0 6px #ff00cc44' }}/>
                <div style={{ fontSize:9, color:'#ff00cc', letterSpacing:1, border:'1px solid #ff00cc44', padding:'2px 8px', borderRadius:10 }}>ENTANGLED</div>
                <div style={{ height:2, width:36, background:'linear-gradient(90deg,#ff00cc,transparent)', boxShadow:'0 0 6px #ff00cc44' }}/>
              </div>
            )}

            {step==='measuring' && (
              <div style={{ fontSize:11, color:'#ffaa00', letterSpacing:2, animation:'blink .6s infinite' }}>MEASURING…</div>
            )}

            {step==='measured' && (() => {
              const pPct = probAtMeasure !== null ? Math.round(probAtMeasure * 100) : null;

              // Measured straight after the H-gates — the algorithm hadn't started.
              if (measureStage === 'sup') {
                return (
                  <div style={{
                    padding:'10px 16px', borderRadius:8, fontSize:11, textAlign:'center',
                    background:'rgba(255,170,0,0.07)', border:'1px solid rgba(255,170,0,0.35)',
                    color:'#ffaa00', animation:'snapIn .35s ease', lineHeight:1.6,
                  }}>
                    <div style={{ fontWeight:'bold', marginBottom:4 }}>
                      ⚡ GOT {TARGETS[measured].label} — randomly
                    </div>
                    <div style={{ fontSize:10, opacity:.8 }}>
                      All 4 states had equal 25% probability. The algorithm hadn't started yet — this is classical chance. Press ① INIT and run the full circuit to see the difference.
                    </div>
                  </div>
                );
              }

              // Measured after the Oracle but before the Diffuser —
              // the key pedagogical moment: the phase tag is invisible.
              if (measureStage === 'oracle') {
                return (
                  <div style={{
                    padding:'10px 16px', borderRadius:8, fontSize:11, textAlign:'center',
                    background:'rgba(255,0,204,0.07)', border:'1px solid rgba(255,0,204,0.3)',
                    color:'#ff00cc', animation:'snapIn .35s ease', lineHeight:1.6,
                  }}>
                    <div style={{ fontWeight:'bold', marginBottom:4 }}>
                      ⚡ GOT {TARGETS[measured].label} — still random
                    </div>
                    <div style={{ fontSize:10, opacity:.8 }}>
                      The oracle tagged {targetLabel} with a phase flip (−), but phase is invisible to measurement — {targetLabel} was still at {pPct ?? 25}%, like everything else. The Diffuser is needed to convert that tag into a probability boost.
                    </div>
                  </div>
                );
              }

              // Measured after over-iterating: Grover is a rotation, and
              // extra iterations rotate PAST the target.
              if (itersAtMeasure >= 2) {
                return (
                  <div style={{
                    padding:'10px 16px', borderRadius:8, fontSize:11, textAlign:'center',
                    background:'rgba(255,170,0,0.07)', border:'1px solid rgba(255,170,0,0.35)',
                    color:'#ffaa00', animation:'snapIn .35s ease', lineHeight:1.6,
                  }}>
                    <div style={{ fontWeight:'bold', marginBottom:4 }}>
                      {correctAnswer ? `✓ GOT ${targetLabel} — by luck` : `✗ GOT ${TARGETS[measured].label} — overshoot`}
                    </div>
                    <div style={{ fontSize:10, opacity:.8 }}>
                      After {itersAtMeasure} iterations, {targetLabel} was at {pPct}%. Each Grover iteration rotates the state by a fixed angle — going past the optimal ≈(π/4)√N count moves you away from the answer, then the probability cycles. Here the sweet spot is exactly 1.
                    </div>
                  </div>
                );
              }

              // The normal full run: one iteration on 2 qubits is EXACT.
              return (
                <div style={{
                  padding:'10px 16px', borderRadius:8, fontSize:11, textAlign:'center',
                  background: correctAnswer ? 'rgba(0,255,136,0.08)' : 'rgba(255,100,34,0.08)',
                  border:`1px solid ${correctAnswer ? '#00ff88' : '#ff6422'}`,
                  color: correctAnswer ? '#00ff88' : '#ff6422',
                  animation:'snapIn .35s ease', lineHeight:1.6,
                }}>
                  <div style={{ fontWeight:'bold' }}>
                    {correctAnswer ? `✓ FOUND ${targetLabel} — with certainty` : `✗ GOT ${TARGETS[measured].label}`}
                  </div>
                  <div style={{ fontSize:10, opacity:.75, marginTop:3 }}>
                    {correctAnswer
                      ? `${targetLabel} was at ${pPct}% before measurement. For 4 items, one Grover iteration is exact — every full run succeeds. At larger N it becomes near-certain rather than certain.`
                      : 'This should be impossible after one full iteration — numerical noise at work!'}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Progress bar */}
          <div style={{ padding:'10px 14px', borderRadius:10, background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ display:'flex', justifyContent:'space-between', marginBottom:8, fontSize:10 }}>
              <span style={{ color:'#555', letterSpacing:1 }}>CIRCUIT PROGRESS</span>
              <span style={{ color:'#444' }}>iter {iterCount}</span>
            </div>
            <div style={{ display:'flex', gap:4 }}>
              {[['#888','INIT'],['#00f5ff','H'],['#ff00cc','ORACLE'],['#ffaa00','DIFFUSE']].map(([col,lbl],i) => {
                const done = stepIdx >= i;
                return (
                  <div key={i} style={{ flex:1, display:'flex', flexDirection:'column', gap:4 }}>
                    <div style={{ height:3, borderRadius:2, transition:'all 0.4s ease', background: done ? col : 'rgba(255,255,255,0.07)', boxShadow: done ? `0 0 6px ${col}` : 'none' }}/>
                    <div style={{ fontSize:9, color: done ? col : '#333', letterSpacing:1, textAlign:'center' }}>{lbl}</div>
                  </div>
                );
              })}
            </div>

            {/* Slow-motion sub-gate trace */}
            {diffStage !== null && (
              <div style={{ display:'flex', gap:4, marginTop:10, animation:'fadeUp .3s ease' }}>
                {DIFFUSER_OPS.map((op, i) => (
                  <div key={i} style={{
                    flex:1, textAlign:'center', padding:'3px 0', borderRadius:4,
                    fontSize:9, letterSpacing:1,
                    color: i === diffStage ? '#ffaa00' : i < diffStage ? '#7a5500' : '#333',
                    border:`1px solid ${i === diffStage ? '#ffaa00' : i < diffStage ? '#7a550055' : 'rgba(255,255,255,0.05)'}`,
                    background: i === diffStage ? 'rgba(255,170,0,0.1)' : 'transparent',
                    transition:'all 0.3s ease',
                  }}>{op.label}</div>
                ))}
              </div>
            )}
          </div>

          {/* Explanation */}
          <ExplanationPanel step={step} iterCount={iterCount} />

          {/* Halo grid with diff */}
          <HaloGrid
            halos={proj.halos}
            prevHalos={prevHalos}
            showDiff={showDiff}
            show={showHalos}
          />

          {/* State vector */}
          <details>
            <summary style={{ fontSize:10, color:'#444', letterSpacing:2, cursor:'pointer', padding:'4px 0', userSelect:'none' }}>
              STATE VECTOR ▸
            </summary>
            <div style={{ marginTop:8, padding:10, borderRadius:6, fontSize:10, lineHeight:1.9, background:'rgba(0,0,0,0.4)', color:'#555' }}>
              {['|00⟩','|01⟩','|10⟩','|11⟩'].map((lbl,i) => {
                const re  = sv[i*2], im = sv[i*2+1];
                const pct = (re**2+im**2)*100;
                return (
                  <div key={i} style={{ display:'flex', gap:10, alignItems:'center' }}>
                    <span style={{ width:30, color:'#444' }}>{lbl}</span>
                    <span style={{ color:'#666', width:150 }}>{re.toFixed(4)} {im>=0?'+':''}{im.toFixed(4)}i</span>
                    <div style={{ height:4, borderRadius:2, transition:'width .5s ease', width:`${Math.min(pct,100)*0.8}px`, background: pct>50 ? '#ffaa00' : '#2a2a3a' }}/>
                    <span style={{ color: pct>50 ? '#ffaa00' : '#444' }}>{pct.toFixed(1)}%</span>
                  </div>
                );
              })}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
