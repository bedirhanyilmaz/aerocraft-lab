# AeroCraft Lab

**Tactical Cyber-Vector aircraft design optimization, 2nd-order transfer function flight dynamics simulator & airline tycoon browser game.**

Play live (auto-published on every version via GitHub Actions → GitHub Pages):
**https://bedirhanyilmaz.github.io/aerocraft-lab/**

## Highlights

- **2nd-Order Transfer Function Flight Physics:**
  - Real-time sub-stepped ODE integration of **Short-Period Pitch Dynamics** $G_{sp}(s)$, **Phugoid Airspeed Mode** $G_{ph}(s)$, and **Propulsion Spool Dynamics** $G_T(s)$.
  - Level 1 puts you in the factory **Coast-Air CX-04** commuter with an intentionally aft CG & undersized tail ($\zeta_{sp} \approx 0.21$), letting you feel real underdamped pitch oscillation before unlocking the **Design Lab** to stabilize your airframe.
- **Nonlinear Engineering Optimization (No Trivial Max/Min Cheese):**
  - Tune **CG Position**, **Tail Area**, **Wing-Tail Distance (Tail Arm)**, **Wingspan**, **Wing Area**, **Wing Shape / Sweep**, **Airfoil Camber**, and **Engine Output**.
  - Parameters start locked (only CG & Tail Area unlocked with a limited Tier-1 window after Level 1) and expand as you earn Coins.
  - Every slider dynamically morphs the visual geometry of your aircraft in both the **Blueprint Hangar** and **Live Flight**, while updating live **2D Step Response / L-D Polar / $C_m$ vs $\alpha$ / S-Plane** plots and an interactive rotatable **3D Isometric Stability Surface Mesh**.
- **Airline Tycoon & Fleet Expansion:**
  - Buy larger aircraft classes (`CX-04` → `VT-12` → `NX-70` → `HX-200`), name your airline, commission commercial fleet units built from your own optimized blueprints, assign skyport routes, retrofit upgrades, and sign strategic **Aviation Contracts**.
- **Engineering Admin Panel:**
  - Inspect exact symbolic & numeric Laplace equations for all three 2nd-order transfer functions, complex poles, overshoot, settling time, Bode plots, aerodynamic derivatives, and live physics overrides.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
```
