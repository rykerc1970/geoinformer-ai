import pytest

from runtime.geopi.scale import counts_to_grams


def test_counts_to_grams_conversion() -> None:
    zero = 653548.9
    cpg = 1017.2287619047619
    assert counts_to_grams(zero, zero, cpg) == pytest.approx(0.0, abs=1e-6)
    assert counts_to_grams(1010029.0, zero, cpg) == pytest.approx(350.0, abs=0.5)


def test_counts_to_grams_rejects_zero_scale_factor() -> None:
    with pytest.raises(ValueError):
        counts_to_grams(1000.0, 500.0, 0.0)