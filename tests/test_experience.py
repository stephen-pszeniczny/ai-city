"""Tests for the experience tracker's engine (src/aicity/experience.py). Made-up dates only."""

from datetime import date

import pytest

from aicity.experience import months_between, progress, sample_start


@pytest.mark.parametrize(
    "start, today, months",
    [
        (date(2020, 3, 10), date(2020, 4, 9), 0),
        (date(2020, 3, 10), date(2020, 4, 10), 1),
        (date(2020, 1, 31), date(2020, 2, 29), 1),
        (date(2021, 1, 31), date(2021, 2, 27), 0),
        (date(2021, 1, 31), date(2021, 2, 28), 1),
        (date(2021, 1, 31), date(2021, 3, 30), 1),
        (date(2021, 1, 31), date(2021, 3, 31), 2),
        (date(2020, 3, 10), date(2022, 3, 10), 24),
        (date(2020, 3, 10), date(2023, 3, 10), 36),
        (date(2030, 1, 1), date(2020, 1, 1), 0),
    ],
)
def test_months_between(start, today, months):
    assert months_between(start, today) == months


def test_progress_takes_out_paused_months_and_never_goes_negative():
    assert progress(date(2020, 3, 10), date(2020, 9, 10), 24, 2) == {"months": 4, "target": 24}
    assert progress(date(2020, 3, 10), date(2020, 4, 10), 24, 5) == {"months": 0, "target": 24}
    assert progress(None, date(2020, 4, 10), 24, 0) == {"months": None, "target": 24}


def test_progress_is_not_capped_at_the_target():
    assert progress(date(2020, 3, 10), date(2023, 3, 10), 24, 0) == {"months": 36, "target": 24}


@pytest.mark.parametrize(
    "today, start",
    [
        (date(2030, 7, 1), date(2030, 1, 1)),
        (date(2030, 8, 31), date(2030, 2, 1)),
        (date(2030, 6, 15), date(2029, 12, 1)),
        (date(2030, 1, 31), date(2029, 7, 1)),
        (date(2030, 12, 31), date(2030, 6, 1)),
    ],
)
def test_sample_start_is_the_first_of_the_month_six_months_back(today, start):
    assert sample_start(today) == start
    assert months_between(sample_start(today), today) == 6
