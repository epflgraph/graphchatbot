# Plots in this course

A continuous plot draws functions of a real x, such as a time t or a frequency ω. A discrete plot draws sequences such as x[n] or h[n] as stems at whole n: use it for any discrete-time signal. Write a partial sum with `sum` and a jump with `sign`, and never use `if`, complex numbers such as `1j`, or prefixes such as `np.`. Some curves of this course, as each plot writes them:

- the partial sums of a Fourier series, such as a square wave's, on a continuous plot with a slider n: `sum(4/pi * sin((2*k + 1)*x) / (2*k + 1) for k in range(n))`
- the real and imaginary parts of e^(jωx), as two curves on a continuous plot with a slider w: `cos(w*x)` and `sin(w*x)`
- a sinc, which needs nothing special at 0, since the plot leaves a gap there: `sin(x)/x`
- the unit step u[n] and the impulse δ[n], on a discrete plot: `(sign(n + 0.5) + 1) / 2` and `1 - abs(sign(n))`
- a signal that starts at n = 0, times the unit step, such as aⁿ u[n] with a slider a: `a**n * (sign(n + 0.5) + 1) / 2`; delayed by one sample, it is the same formula with n - 1 in place of n
