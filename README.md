# Brake One Car

This ring-road experiment compares linear stability predictions for a finite-particle follow-the-leader model with the simulated response to braking. Under **Growth rate by mode**, the predicted rate and the rate measured from the simulated speeds appear side by side for the same mode. **Wave evolution** tracks what happens later.

Stop-and-go waves are self-sustained waves in which vehicles repeatedly brake and accelerate while the wave propagates **backward** through traffic.

## Run the experiment

For GitHub Pages, upload the self-contained **index.html** to the same repository folder as the existing site entry. Open **index.html** in a browser to run the same version offline. The app runs offline with no installation. The ring opens at time zero with 108 physical cars on 2000 m of road (0.054 cars/m). Set **End time (s)** to the duration you want. The default is 3000 s. Integer and decimal seconds are accepted. Edit the length, count, mean density, braked IDs or brake strength. Valid edits immediately update the initial ring, spacing, speeds and linear prediction. The trajectory and modal measurements refresh after a short typing pause. Changing display units preserves the current experiment and playback time. Enter a time on the slider or choose **Go to onset** to inspect the same instant in both views. Press **Brake one car** to replay the initial brake. Trajectories and densities build up to the ring clock. The left pane contains the experiment settings. Playback sits below the ring and trajectories, and each plot has its own controls. The trajectory view starts with a 300 s window. Both density maps start with the full run. Their window can be adjusted independently of the trajectories. The CSV uses SI distances and seconds. Use **Export CSV** for the full sampled modal history and fitted rates.

With **Fixed-density refinement** selected, choose 0.054 vehicles/m and run N = 30, 70 and 150 at the same mean density, road length and brake fraction. Then select 0.018 vehicles/m as a stable control. Each particle represents mass κ = ρ̄L/N. Changing N at fixed density changes the resolution of the same total mass. The single-particle perturbation also narrows in physical space as N increases. A comparison of onset times across N therefore includes a change in initial perturbation width.

The default **Physical cars** setting uses κ = 1 and ρ̄ = N/L. Editing N or L updates the density. When editing density, **Keep ring length** adjusts N to the nearest admissible whole count (at least two). The form shows the realized density. **Keep car count** instead sets L = N/ρ̄. Reducing the count drops brake IDs outside the new range when the edit is committed. In refinement mode the density is prescribed and the model computes κ = ρ̄L/N.

For a direct comparison, leave the length at 2000 m, brake car 0 by 2% and change density from 0.054 to 0.030 veh/m. The count falls from 108 to 60. The new trajectory panel and measured slopes are computed from the new run, and playback returns to the time you selected. The growth-rate plot initially shows all modes against physical wavenumber in rad/m. A dashed curve shows the preceding equilibrium prediction on the same axes after an equilibrium edit.

### Compare microscopic and ARZ density

Open **Convergence analysis** to compare seven microscopic space–time density maps, followed by the numerical ARZ reference. The initial particle counts are 15, 30, 70, 150, 200, 500 and 10,000. You can enter seven increasing counts. Each panel shows time in seconds horizontally and periodic road position vertically on a shared density color scale. All eight runs use the simulator’s ring, mean density and initial brake intervals. For each count, a particle carries mass κ = ρ̄L/N and its initial speed uses the fraction of its headway covered by the original brake. ARZ uses the corresponding cell-average initial speed. The comparison defaults to the full simulation. You can also select the first 120 or 300 s. For longer windows the maps retain up to 601 time samples, including the exact final time. The solver still advances at its integration steps. Choose the ARZ grid to change the common road cells used for comparison.

The default N = 10,000 map loads from a lossless copy of the original simulation. It covers all three spatial grids and saves one density field every 2 s up to 3000 s. Both microscopic comparison panels use those values when the physical settings and requested times match. For a new high-particle-count experiment, the map fills from left to right as the solver advances. Completed maps can be reused in the same browser.

The first growth-rate plot overlays the seven finite-particle spectra and inviscid ARZ at the ring wavenumbers k = 2πm/L. A particle spectrum ends at m = ⌊N/2⌋. Each growth plot defaults to the first 100 modes. Choose a shorter or longer mode range, or all resolved modes. For very large spectra the renderer samples integer modes. The viscosity comparison selects the largest N whenever the particle-count list changes. You can select any of the seven N values. The five editable viscosities default to 0.5, 5, 50, 70 and 100 m². The six density maps share a grid, time interval, brake footprint and color scale. The microscopic map uses the selected refinement run.

Viscous ARZ adds (ν/τ)uₓₓ to the equation for w = u + h(ρ). For z = σ + ikU(ρ̄), the dispersion relation is z² + [(1 + νk²)/τ − ikρ̄h′(ρ̄)]z + ikρ̄U′(ρ̄)/τ = 0. The plots show the larger real part of the two roots. With ν = 0 this gives the inviscid reference. The density solver splits periodic, centered, backward-Euler diffusion of velocity from advection and relaxation. It holds density fixed during the diffusion step and reconstructs ρw from the updated velocity. Very small viscosity effects can be difficult to distinguish on a coarse ARZ grid.


### Select the initial disturbance

IDs run from 0 to N−1. Enter, for example, `0` or `0, 75` when N = 150, or tap those cars on the ring. An empty selection gives unperturbed traffic. At t = 0 all selected cars receive the same fractional reduction ε. The other speeds and all initial positions retain their uniform values. At t > 0 every car obeys the same unforced ODE. Each run is deterministic. Enter a reduction of zero to check uniform flow.

For a set S of braked IDs, the initial nonzero speed-mode coefficient is proportional to the sum of exp(−2πimj/N) over j in S. Two equally braked cars half a ring apart cancel every odd mode. At N = 150, L = 2 km and 54 veh/km, braking car 0 alone gives dominant mode 3 at onset (134 s). Braking cars 0 and 75 excites only even modes in exact arithmetic. Mode 4 is the fastest growing even mode and dominates at onset (122 s). The theoretical spectrum of the uniform state is the same for both runs.

## Model and experiment

The dynamical system follows Eq. (5) in B. Nwonu's December 2026 dissertation proposal. On a periodic road with $x_N=x_0+L$ and $u_N=u_0$, particles indexed from 0 to N−1 obey

$$
\dot x_j=u_j,\qquad \rho_j=\frac{\kappa}{x_{j+1}-x_j},\qquad
\dot u_j=\frac{\rho_j^2 h'(\rho_j)}{\kappa}(u_{j+1}-u_j)+\frac{U(\rho_j)-u_j}{\tau}.
$$

The workshop constitutive functions are illustrative. Reproducing a particular dissertation figure requires its functions, parameters and initial data. The three functions to change are equilibrium, equilibriumSlope and hesitationSlope at the top of model.js.

$$
U(\rho)=\frac{u_f}{1+\exp((\rho-\rho_c)/s)},\qquad
h(\rho)=c\log(\rho/\rho_{\rm ref}).
$$

Only the derivative of h enters. Any fixed positive reference density gives the same dynamics.

| Parameter | Workshop value |
| --- | --- |
| Road length L | Editable, default 2,000 m |
| Mean density ρ̄ | Editable at fixed mean density, default 0.054 veh/m. Derived as N/L for physical cars. |
| Number of particles N | Integer input, browser default 108, baseline refinement example 70 |
| Free speed, transition center and width | 30 m/s, 0.050 veh/m and 0.012 veh/m |
| Hesitation coefficient c | 13 m/s |
| Relaxation time τ | 30 s |
| Perturbation | At t = 0, reduce the speed of each selected particle by εU(ρ̄). Defaults to particle 0 and ε = 0.02. All headways initially equal L/N. |
| Integrator | Classical RK4, maximum Δt = 0.2 s with smaller steps for short headways, output every 2 s plus the exact user-selected end time |

## Discrete linear prediction

Set $a=\bar\rho^2h'(\bar\rho)/\kappa$, $b=-\bar\rho^2U'(\bar\rho)/\kappa$ and $D_m=\exp(2\pi i m/N)-1$. Linearization about uniform flow gives

$$
\lambda^2 + (1/\tau-aD_m)\lambda - (b/\tau)D_m=0.
$$

For $m=1,\ldots,\lfloor N/2\rfloor$, the growth rate is the larger real part of the two roots. We rank the positive rates and report the fastest. Physical wavenumber $k_m=2\pi m/L$ has units rad/m and wavelength $L/m$ has units m. Conjugate modes encode the same real oscillation. The neutral translation mode is excluded.

## Measurement

- Subtract the instantaneous particle mean speed and compute the discrete Fourier transform over particle labels. For nonzero m, report the one-sided sinusoidal amplitude in m/s, including the even-N Nyquist normalization. Linear growth is measured in the label coordinate. The trajectory view uses physical road position.
- Fit the slope of natural log amplitude versus time by ordinary least squares in the selected window. Also report R². A mode with amplitude ≤ 1e−10 m/s anywhere in the window has no fit. Both eigenbranches can contribute during the initial transient, and nonlinearity can affect the later fit.
- Set onset to the first sampled time with speed standard deviation ≥ 0.01 U(ρ̄). Record the dominant Fourier mode at that time. Count connected runs of particles slower than the instantaneous mean speed minus 0.5 standard deviations, with periodic wraparound. This operational wave count depends on the cutoff, observable and sampling interval. It can differ from the dominant Fourier mode for a localized wave packet.
- The Wave evolution panel compares onset, the current playback frame and the chosen end time. A dominant-mode tie within a relative tolerance of 10⁻¹² has no unique mode. The gold headway arcs on the ring show the detectable slow regions. The CSV column slow_regions gives the raw count, including below-threshold fluctuations.
- The final count is labeled persistent when it stays positive and constant at every saved sample over the last two relaxation times (60 s), with at least three samples and speed standard deviation spanning at most 5% of its maximum in that interval. The interval starts at the sample at or immediately before the cutoff. A short, fading or still-evolving run reports that outcome. The test describes the simulated interval. Use **Go to onset** and **Go to end** to compare the corresponding ring states.
- With the default 108 physical cars on 2 km and a 2% brake, the first detectable disturbance at 138 s has dominant mode 3 and two slow regions. The dominant mode switches to 2 at 304 s and to 1 at 542 s. At 720 s one slow region meets the finite-time persistence test over 660–720 s.
- In the trajectory plot, time increases rightward and road position increases upward. Dark traces follow the selected cars. Every trajectory window shows the same set of vehicle IDs. In the default 108-car experiment that is 54 evenly spaced cars, including car 0. The full-run view uses thinner lines for longer time spans, and the legend reports the displayed count. All selected cars stay visible. The simulation and wave counts use every car. Colors throughout encode speed relative to the initial equilibrium for the chosen density.

### Baseline results

| Mean density (veh/km) | N | Fastest growing mode | Dominant mode at onset | Slow regions at onset | Onset (s) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 54 | 30 | 1 | 1 | 2 | 176 |
| 54 | 70 | 2 | 2 | 2 | 146 |
| 54 | 150 | 3 | 3 | 2 | 134 |
| 18 | 30, 70, 150 | None | — | — | Unreached through 720 |

With N = 70 at 54 veh/km, theory gives 0.0224330 per second for mode 2. The simulation gives 0.0224407 per second over 60–120 s. Halving the time step preserves the sampled onset, dominant mode and slow-region count for all three dense runs. These are numerical results for this specified example.

## Reproduce and verify

Use Node.js 18 or newer and run from the repository root.

```sh
node --test
```

Each run executes in a cancellable browser worker when available. The code estimates the required output memory before allocating the sampled history. For larger N it uses Bluestein’s FFT on the actual particle grid, including odd N.

To regenerate the default N = 10,000 density data after changing the model or its default experiment, run `node scripts/build-density-preset.cjs` and review the preset-matching conditions in `app.js`. The generator runs the full microscopic simulation.

For development, edit the HTML in `simulator.template.html` and the JavaScript and CSS in their source files. Run `node scripts/build-pages.cjs` to regenerate the deployable `index.html` before testing and publishing.

The tests cover the finite-N stability inequality, a manufactured sinusoid and the periodic counting rule, uniform flow, time-step refinement, and every preset. A browser can run the experiment without Node.

## Update the existing GitHub Pages site

Extract the GitHub update ZIP. Upload its self-contained **index.html** at the root of the existing **BlessingNwonu/Stop-and-Go-Waves** repository on **main** and commit the change. This replaces the site's entry page at the same path. After Pages deploys, the advisor link is [the existing Stop-and-Go-Waves site](https://blessingnwonu.github.io/Stop-and-Go-Waves/).

## Space–time density comparison

The trajectory plot and both density maps use the same road-position and time axes, with time increasing to the right and road position increasing upward. Use **Trajectory window** for the paths and **Density window** for the pair of maps. Each offers the last 30, 120 or 300 seconds or the full run. Tap a density map to inspect both cell averages at the same position and time. Both maps share one color scale. Pausing freezes the ring and plots together. Seeking backward removes later samples from the displayed history. Growth fits use only elapsed samples within the chosen window, while the CSV contains the completed experiment.

The microscopic map integrates the piecewise constant headway density κ/(xⱼ₊₁−xⱼ) onto 384 fixed road cells with periodic wrapping. The macroscopic map independently evolves conservative relaxed ARZ for Q=(ρ,ρw), w=u+h(ρ), flux uQ and source (0,ρ(U(ρ)−u)/τ). It starts at the same uniform density. The initial speed reduction on each selected vehicle’s forward headway is projected onto the grid by fractional overlap. The Eulerian finite-volume method uses minmod reconstruction in density and w, local Rusanov fluxes, SSP-RK2 transport with CFL 0.35, and a split exact relaxation update at fixed density. The finite grid introduces numerical diffusion. Both maps are sampled at the particle output times.
