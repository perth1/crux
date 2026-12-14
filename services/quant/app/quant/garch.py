"""GARCH(1,1) volatility forecast of a return series (PLAN.md §12 Phase 8).

    r_t = mu + e_t,   e_t = sigma_t z_t,   z_t ~ N(0, 1)
    sigma_t^2 = omega + alpha e_{t-1}^2 + beta sigma_{t-1}^2

Fitted by Gaussian maximum likelihood on daily returns (scaled to percent for conditioning) with
omega > 0, alpha, beta >= 0 and alpha + beta < 1, so the variance mean-reverts to
omega / (1 - alpha - beta). The h-step variance forecast is
    E[sigma_{T+h}^2] = s^2 + (alpha + beta)^(h-1) (sigma_{T+1}^2 - s^2),
and the volatility expected over the next h days is the root of the mean of those h variances.

Historical volatility treats every day of the lookback alike; GARCH weights recent days more,
so after a calm (or stormy) spell it says where volatility is now and how fast it is expected to
drift back to its long-run level.
"""

from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize
from scipy.signal import lfilter

TRADING_DAYS = 252
MIN_OBSERVATIONS = 250
"""About a year of daily returns; fewer and the parameters are mostly noise."""
MAX_PERSISTENCE = 0.9999
HORIZONS = (1, 5, 21, 63, 126, 252)
"""Trading days: next day, week, month, quarter, half year, year."""
_SCALE = 100.0


@dataclass(frozen=True)
class GarchForecast:
    omega: float  # per day, in decimal-return units squared
    alpha: float
    beta: float
    persistence: float  # alpha + beta
    half_life_days: float | None  # days for a shock to the variance to halve; None if no decay
    long_run_vol: float  # annualised
    current_vol: float  # annualised, the conditional volatility for the next day
    sample_vol: float  # annualised, plain standard deviation of the same returns
    horizons: list[tuple[int, float]]  # (days ahead, annualised average volatility over them)
    path: list[float]  # annualised conditional volatility for each of the next 252 days
    history: list[float]  # annualised conditional volatility of each fitted day
    observations: int
    log_likelihood: float


def _variances(params: np.ndarray, e: np.ndarray, start: float) -> np.ndarray:
    """s2[t] is the variance of e[t]; s2[-1] is the forecast for the next day.

    The recursion s2[t+1] = omega + alpha e[t]^2 + beta s2[t] is a first-order linear filter, so
    lfilter runs it in C (the likelihood is evaluated a few hundred times per fit).
    """
    omega, alpha, beta = params
    out = lfilter([1.0], [1.0, -beta], omega + alpha * e**2, zi=[beta * start])[0]
    return np.concatenate(([start], out))


def _neg_loglik(params: np.ndarray, e: np.ndarray, start: float) -> float:
    s2 = _variances(params, e, start)[:-1]
    if not np.all(np.isfinite(s2)) or np.any(s2 <= 0):
        return 1e12
    return float(0.5 * np.sum(np.log(2 * np.pi) + np.log(s2) + e**2 / s2))


def fit_garch(returns: np.ndarray) -> GarchForecast:
    """Fit GARCH(1,1) to daily simple returns and forecast. Raises ValueError when there is too
    little data, no variation, or no fit with mean reversion."""
    r = np.asarray(returns, dtype=float)
    r = r[np.isfinite(r)]
    if len(r) < MIN_OBSERVATIONS:
        raise ValueError(f"need at least {MIN_OBSERVATIONS} daily returns, got {len(r)}")
    x = r * _SCALE
    e = x - x.mean()
    var = float(e.var())
    if var <= 1e-12:
        raise ValueError("returns do not vary")

    best: tuple[float, np.ndarray] | None = None
    for a0, b0 in ((0.05, 0.90), (0.10, 0.80), (0.02, 0.97), (0.20, 0.60)):
        x0 = np.array([var * (1 - a0 - b0), a0, b0])
        res = minimize(
            _neg_loglik,
            x0,
            args=(e, var),
            method="SLSQP",
            bounds=[(1e-8 * var, 10 * var), (0.0, 1.0), (0.0, 1.0)],
            constraints=[{"type": "ineq", "fun": lambda p: MAX_PERSISTENCE - p[1] - p[2]}],
            options={"maxiter": 500, "ftol": 1e-10},
        )
        p = np.asarray(res.x, dtype=float)
        ok = p[0] > 0 and p[1] >= -1e-9 and p[2] >= -1e-9 and p[1] + p[2] <= MAX_PERSISTENCE + 1e-9
        if ok and np.isfinite(res.fun) and (best is None or res.fun < best[0]):
            best = (float(res.fun), np.clip(p, [p[0], 0.0, 0.0], None))
    if best is None:
        raise ValueError("GARCH fit did not converge")

    nll, params = best
    omega, alpha, beta = (float(v) for v in params)
    persistence = alpha + beta
    s2 = _variances(params, e, var)
    long_run = omega / (1 - persistence)
    next_var = float(s2[-1])
    steps = np.arange(1, TRADING_DAYS + 1)
    path = long_run + persistence ** (steps - 1) * (next_var - long_run)
    mean_var = np.cumsum(path) / steps

    def annual(v: float | np.ndarray) -> np.ndarray:
        return np.sqrt(np.asarray(v) * TRADING_DAYS) / _SCALE

    return GarchForecast(
        omega=omega / _SCALE**2,
        alpha=alpha,
        beta=beta,
        persistence=persistence,
        half_life_days=float(np.log(0.5) / np.log(persistence)) if 0 < persistence < 1 else None,
        long_run_vol=float(annual(long_run)),
        current_vol=float(annual(next_var)),
        sample_vol=float(r.std(ddof=1) * np.sqrt(TRADING_DAYS)),
        horizons=[(h, float(annual(mean_var[h - 1]))) for h in HORIZONS],
        path=[float(v) for v in annual(path)],
        history=[float(v) for v in annual(s2[:-1])],
        observations=len(r),
        log_likelihood=-nll + len(e) * float(np.log(_SCALE)),
    )
