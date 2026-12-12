from app.data.ttl_cache import TTLCache


def test_expires_after_ttl() -> None:
    now = [0.0]
    cache: TTLCache[str, int] = TTLCache(ttl_seconds=10, max_entries=4, clock=lambda: now[0])
    cache.put("a", 1)
    assert cache.get("a") == 1
    now[0] = 10.0
    assert cache.get("a") is None


def test_evicts_least_recently_used() -> None:
    cache: TTLCache[str, int] = TTLCache(ttl_seconds=60, max_entries=2)
    cache.put("a", 1)
    cache.put("b", 2)
    assert cache.get("a") == 1  # a is now the most recent
    cache.put("c", 3)
    assert cache.get("b") is None
    assert cache.get("a") == 1
    assert cache.get("c") == 3
