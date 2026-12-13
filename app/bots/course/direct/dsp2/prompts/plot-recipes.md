# Plots in this course

A continuous plot draws functions of a real x, which is the frequency ω for a frequency response. A discrete plot draws sequences such as an input x[n], an output y[n] or an impulse response h[n] as stems at whole n. Write a partial sum with `sum` and a jump with `sign`, and never use `if`, complex numbers such as `1j`, or prefixes such as `np.`. A magnitude response |H(e^jω)| is written with the cos and sin of x. Some curves of this course, as each plot writes them:

- the leaky integrator's magnitude response, on a continuous plot with a slider lam for λ: `(1 - lam) / sqrt(1 - 2*lam*cos(x) + lam**2)`
- an ideal lowpass with cutoff wc, truncated to n taps on each side, on a continuous plot: `wc/pi + sum(2*sin(k*wc)/(pi*k) * cos(k*x) for k in range(1, n + 1))`
- a sinc, which needs nothing special at 0, since the plot leaves a gap there: `sin(x)/x`
- the unit step u[n] and the impulse δ[n], on a discrete plot: `(sign(n + 0.5) + 1) / 2` and `1 - abs(sign(n))`
- the leaky integrator's impulse response (1 − λ) λⁿ u[n], on a discrete plot: `(1 - lam) * lam**n * (sign(n + 0.5) + 1) / 2`
- a filter's output, such as (x[n] + x[n − 1]) / 2: the input's formula once in n and once with n - 1 in place of n, each times its own unit step
