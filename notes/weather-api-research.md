# Referências meteorológicas

- Open-Meteo documentação: https://open-meteo.com/en/docs
  - Variáveis horárias: temperature_2m, precipitation_probability, precipitation, rain, showers, weather_code, wind_speed_10m, wind_gusts_10m.
  - Variáveis diárias: temperature_2m_max, temperature_2m_min, precipitation_probability_max/mean/min, precipitation_sum, rain_sum, showers_sum, weather_code, wind_speed_10m_max, wind_gusts_10m_max, sunrise e sunset.
  - A API foi testada para latitude=-16.701356, longitude=-54.683864, timezone=America/Cuiaba; respondeu com ponto de grade aproximado -16.69596,-54.67047.
- Endpoint de teste: https://api.open-meteo.com/v1/forecast?latitude=-16.701356&longitude=-54.683864&timezone=America%2FCuiaba&forecast_days=7&current=temperature_2m,weather_code,precipitation,wind_speed_10m,wind_gusts_10m&hourly=temperature_2m,precipitation_probability,precipitation,rain,showers,weather_code,wind_speed_10m,wind_gusts_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,rain_sum,showers_sum,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset
- WeatherAPI documentação: https://www.weatherapi.com/docs/forecast-api/
- WeatherAPI preços: https://www.weatherapi.com/pricing
