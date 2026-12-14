import itertools

import numpy as np
import pytest

from app.quant.garch import HORIZONS, MIN_OBSERVATIONS, TRADING_DAYS, fit_garch


def simulate(
    n: int, omega: float, alpha: float, beta: float, seed: int, mu: float = 3e-4
) -> np.ndarray:
    rng = np.random.default_rng(seed)
    s2 = omega / (1 - alpha - beta)
    out = np.empty(n)
    for t in range(n):
        e = np.sqrt(s2) * rng.standard_normal()
        out[t] = mu + e
        s2 = omega + alpha * e**2 + beta * s2
    return out


def test_recovers_known_parameters() -> None:
    omega, alpha, beta = 2e-6, 0.08, 0.90
    g = fit_garch(simulate(5000, omega, alpha, beta, seed=7))
    assert g.alpha == pytest.approx(alpha, abs=0.03)
    assert g.beta == pytest.approx(beta, abs=0.04)
    assert g.persistence < 1
    long_run = np.sqrt(omega / (1 - alpha - beta) * TRADING_DAYS)  # 10.04%
    assert g.long_run_vol == pytest.approx(long_run, rel=0.2)
    assert g.half_life_days == pytest.approx(np.log(0.5) / np.log(g.persistence))


def test_forecast_reverts_to_long_run_level() -> None:
    g = fit_garch(simulate(3000, 2e-6, 0.08, 0.90, seed=11))
    assert g.path[0] == pytest.approx(g.current_vol)
    assert len(g.path) == TRADING_DAYS
    assert [h for h, _ in g.horizons] == list(HORIZONS)
    # Monotone from today's level towards the long-run one, whichever side it starts on.
    gaps = [abs(v - g.long_run_vol) for v in g.path]
    assert all(b <= a + 1e-12 for a, b in itertools.pairwise(gaps))
    vols = [v for _, v in g.horizons]
    lo, hi = sorted((g.current_vol, g.long_run_vol))
    assert all(lo - 1e-12 <= v <= hi + 1e-12 for v in vols)
    assert len(g.history) == g.observations == 3000


def test_after_a_shock_current_volatility_is_above_the_long_run() -> None:
    r = simulate(2000, 2e-6, 0.08, 0.90, seed=3)
    r[-5:] = [-0.06, 0.05, -0.07, 0.04, -0.05]
    g = fit_garch(r)
    assert g.current_vol > 1.5 * g.long_run_vol
    assert g.horizons[0][1] > g.horizons[-1][1]


def test_white_noise_fits_without_blowing_up() -> None:
    r = np.random.default_rng(5).normal(0, 0.01, 1500)
    g = fit_garch(r)
    assert g.persistence <= 0.9999 + 1e-9
    assert g.sample_vol == pytest.approx(0.01 * np.sqrt(TRADING_DAYS), rel=0.05)
    assert g.long_run_vol == pytest.approx(g.sample_vol, rel=0.25)


def test_refuses_short_or_flat_series() -> None:
    with pytest.raises(ValueError, match="at least"):
        fit_garch(np.full(MIN_OBSERVATIONS - 1, 0.001))
    with pytest.raises(ValueError, match="do not vary"):
        fit_garch(np.zeros(MIN_OBSERVATIONS + 10))
