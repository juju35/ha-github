"""The GitHub requests left this hour."""

from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from custom_components.github_card.rate import RATE_URL, async_rate


async def test_rate(hass, aioclient_mock: AiohttpClientMocker):
    assert await async_rate(hass) == {}  # no GitHub integration
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    count = {"limit": 5000, "remaining": 4812, "reset": 1798000000, "used": 188}
    aioclient_mock.get(
        RATE_URL, json={"resources": {"core": count, "graphql": count | {"remaining": 0}, "search": count}}
    )
    rest = {"remaining": 4812, "limit": 5000, "reset": 1798000000}
    assert await async_rate(hass) == {"rest": rest, "graphql": rest | {"remaining": 0}}
    aioclient_mock.clear_requests()
    aioclient_mock.get(RATE_URL, status=503)
    assert await async_rate(hass) == {}
