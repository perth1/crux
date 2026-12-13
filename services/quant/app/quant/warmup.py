"""A tiny optimization on synthetic data, run once at startup."""

import numpy as np
import pandas as pd

from app.quant.optimizer import Constraints, optimize


def warm_up() -> None:
    rng = np.random.default_rng(0)
    returns = pd.DataFrame(rng.normal(0.002, 0.02, (60, 3)), columns=["a", "b", "c"])
    optimize(
        returns,
        periods_per_year=52,
        constraints=Constraints(asset_class={"a": "x", "b": "x", "c": "y"}),
        objective="max_sharpe",
        rf=0.0,
        with_frontier=False,
    )
