"""Regression tests for the classifier hardening (sponsor YES/NO, US-location, section)."""
from classify import tags, us_job, section


def sp(s):
    return tags(s)[0]["sponsor"]


def test_sponsor_no_covers_never_and_contractions():
    # "never sponsor" and contractions (including curly apostrophes) are the employer saying no
    assert sp("We never sponsor work visas.") is False
    assert sp("We aren’t able to sponsor visas for this role.") is False
    assert sp("Unfortunately we don’t sponsor employment visas.") is False


def test_sponsor_no_survives_a_line_break_in_the_negation():
    # a hard-wrapped description must not split "not" from "able" and flip the meaning to a YES
    assert sp("We are not\nable to sponsor visas.") is False


def test_sponsor_no_kept_when_sentence_mentions_visa_and_export_license():
    # the export-license filter must not drop a sentence that also refuses visa sponsorship
    assert sp("We do not sponsor visas or export licenses.") is False


def test_non_visa_sponsorship_is_not_a_yes():
    # "sponsor" has non-visa meanings; none of these should tag the employer as sponsoring work visas
    assert sp("Tuition sponsorship available.") is None
    assert sp("We sponsor several employee resource groups.") is None
    assert sp("You will have a sponsor and a mentor.") is None
    assert sp("Our team sponsors a local charity 5k race each year.") is None


def test_real_visa_sponsorship_yes_is_preserved():
    assert sp("We will sponsor work visas for this position.") is True
    assert sp("Sponsorship is available for this position and other select roles.") is True


def test_export_license_filter_is_scoped_to_sponsorship_only():
    # a citizenship requirement stated alongside an export license must still tag citizen
    assert tags("U.S. citizen required for export license.")[0]["citizen"] is True
    # and an export-license-only sentence still doesn't create a sponsor tag
    assert sp("Must comply with U.S. export control laws without sponsorship for an export license.") is None


def test_us_job_foreign_city_with_ambiguous_state_code_is_not_us():
    # a US state code that doubles as a country code must not keep a foreign city
    assert us_job("Munich, DE") is False
    assert us_job("Toronto, CA") is False
    assert us_job("Bengaluru, IN") is False


def test_us_job_full_state_name_is_us():
    assert us_job("Albuquerque, New Mexico") is True
    assert us_job("Santa Fe, New Mexico") is True
    # a foreign city before a word that is also a US state name is still foreign
    assert us_job("Tbilisi, Georgia") is False


def test_us_job_us_towns_named_like_foreign_cities_are_not_regressed():
    assert us_job("London, KY") is True       # London, Kentucky
    assert us_job("Cairo, IL") is True         # Cairo, Illinois
    assert us_job("Naples, FL") is True
    assert us_job("Lebanon, IN") is True       # Lebanon, Indiana


def test_us_job_multi_location_is_us_if_any_part_is():
    assert us_job("Seattle, WA; Toronto, ON") is True
    assert us_job("Toronto, ON | Austin, TX") is True
    assert us_job("Toronto, ON; Vancouver, BC") is False


def test_class_of_year_is_new_grad():
    # the "Class of <year>" branch used to fail because of a missing space after "of"
    assert section("Associate Engineer", "Open to the Class of 2027.") == "new_grad"
