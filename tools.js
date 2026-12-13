/* Agent tools. Add your own: a schema here + a case in runTool. */

export const TOOL_SCHEMAS = [
  {
    name: "get_time",
    description: "Current date and time in a given IANA timezone.",
    input_schema: {
      type: "object",
      properties: {
        timezone: { type: "string", description: "e.g. Asia/Karachi" },
      },
      required: ["timezone"],
    },
  },
  {
    name: "get_weather",
    description:
      "Live weather for any city or place: current conditions plus a short forecast. Use this whenever the user asks about weather, temperature, rain or how hot or cold it is somewhere.",
    input_schema: {
      type: "object",
      properties: {
        place: {
          type: "string",
          description: "City or place name, e.g. 'Mansehra' or 'Mansehra, Pakistan'",
        },
        days: {
          type: "integer",
          description: "How many days of forecast, 1 to 5. Default 3.",
        },
      },
      required: ["place"],
    },
  },
];

/* Open-Meteo weather codes -> plain English */
const WEATHER_CODES = {
  0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
  45: "fog", 48: "freezing fog", 51: "light drizzle", 53: "drizzle",
  55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain",
  66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "light showers", 81: "showers", 82: "violent showers",
  85: "snow showers", 86: "heavy snow showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail",
};
const describe = (code) => WEATHER_CODES[code] ?? "unknown";

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).hostname}`);
  return res.json();
}

export async function runTool(name, input) {
  switch (name) {
    case "get_time":
      return {
        now: new Date().toLocaleString("en-GB", { timeZone: input.timezone }),
        timezone: input.timezone,
      };

    case "get_weather": {
      // 1. place name -> coordinates
      const geo = await getJson(
        "https://geocoding-api.open-meteo.com/v1/search" +
          `?name=${encodeURIComponent(input.place)}&count=1&language=en&format=json`
      );
      const hit = geo.results?.[0];
      if (!hit) return { error: `No place found named "${input.place}".` };

      // 2. coordinates -> weather
      const days = Math.min(Math.max(input.days ?? 3, 1), 5);
      const w = await getJson(
        "https://api.open-meteo.com/v1/forecast" +
          `?latitude=${hit.latitude}&longitude=${hit.longitude}` +
          "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m" +
          "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
          `&timezone=auto&forecast_days=${days}`
      );

      const c = w.current;
      return {
        place: [hit.name, hit.admin1, hit.country].filter(Boolean).join(", "),
        current: {
          temperature_c: c.temperature_2m,
          feels_like_c: c.apparent_temperature,
          humidity_pct: c.relative_humidity_2m,
          wind_kmh: c.wind_speed_10m,
          conditions: describe(c.weather_code),
        },
        forecast: w.daily.time.map((date, i) => ({
          date,
          high_c: w.daily.temperature_2m_max[i],
          low_c: w.daily.temperature_2m_min[i],
          rain_chance_pct: w.daily.precipitation_probability_max[i],
          conditions: describe(w.daily.weather_code[i]),
        })),
      };
    }

    default:
      throw new Error(`unknown tool: ${name}`);
  }
  }
