const apiKey = "88a2758d9776ee12ac87a8b1b6eba244";

let currentUnit = "metric";
let currentCity = "";

const weatherIcon = document.getElementById("weatherIcon");

/* =====================================================================
   CITY AUTOCOMPLETE SUGGESTIONS
   Queries the OpenWeatherMap geocoding API and shows a live dropdown.
   ===================================================================== */

const cityInput = document.getElementById("cityInput");
const suggestionsEl = document.getElementById("suggestions");
let suggestionItems = [];
let activeSuggestion = -1;
let suggestionTimer = null;

async function fetchCitySuggestions(query) {
    if (query.length < 1) {
        clearSuggestions();
        return;
    }

    try {
        const response = await fetch(
            `https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(query)}&limit=6&appid=${apiKey}`
        );
        const data = await response.json();
        renderSuggestions(data);
    } catch (error) {
        console.log(error);
        clearSuggestions();
    }
}

function renderSuggestions(list) {
    suggestionsEl.innerHTML = "";
    suggestionItems = [];
    activeSuggestion = -1;

    if (!list || list.length === 0) {
        suggestionsEl.style.display = "none";
        return;
    }

    list.forEach((item, index) => {
        const name = item.name;
        const region = [item.state, item.country].filter(Boolean).join(", ");
        suggestionItems.push(name);

        const li = document.createElement("li");
        li.innerHTML = `
            <span>${name}</span>
            <span class="sug-country">${region}</span>
        `;
        li.addEventListener("click", () => {
            cityInput.value = name;
            clearSuggestions();
            getWeather();
        });
        suggestionsEl.appendChild(li);
    });

    suggestionsEl.style.display = "block";
}

function clearSuggestions() {
    suggestionsEl.innerHTML = "";
    suggestionsEl.style.display = "none";
    suggestionItems = [];
    activeSuggestion = -1;
}

function highlightSuggestion() {
    const items = suggestionsEl.querySelectorAll("li");
    items.forEach((li, i) => {
        li.classList.toggle("active", i === activeSuggestion);
    });
    if (activeSuggestion >= 0 && suggestionItems[activeSuggestion]) {
        cityInput.value = suggestionItems[activeSuggestion];
    }
}

const clearBtn = document.getElementById("clearBtn");

function toggleClearBtn() {
    clearBtn.style.display = cityInput.value.trim().length > 0 ? "flex" : "none";
}

cityInput.addEventListener("input", () => {
    toggleClearBtn();
    const query = cityInput.value.trim();
    if (query.length === 0) {
        clearSuggestions();
        return;
    }
    clearTimeout(suggestionTimer);
    suggestionTimer = setTimeout(() => fetchCitySuggestions(query), 300);
});

cityInput.addEventListener("focus", () => {
    toggleClearBtn();
    const query = cityInput.value.trim();
    if (query.length > 0) {
        fetchCitySuggestions(query);
    }
});

clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cityInput.value = "";
    toggleClearBtn();
    clearSuggestions();
    cityInput.focus();
});

cityInput.addEventListener("keydown", (e) => {
    const items = suggestionsEl.querySelectorAll("li");
    if (suggestionsEl.style.display === "none" || items.length === 0) return;

    if (e.key === "ArrowDown") {
        e.preventDefault();
        activeSuggestion = (activeSuggestion + 1) % items.length;
        highlightSuggestion();
    } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeSuggestion = (activeSuggestion - 1 + items.length) % items.length;
        highlightSuggestion();
    } else if (e.key === "Enter") {
        if (activeSuggestion >= 0) {
            e.preventDefault();
            cityInput.value = suggestionItems[activeSuggestion];
            clearSuggestions();
            getWeather();
        } else {
            e.preventDefault();
            clearSuggestions();
            getWeather();
        }
    } else if (e.key === "Escape") {
        clearSuggestions();
    }
});

document.addEventListener("click", (e) => {
    if (!e.target.closest(".search")) {
        clearSuggestions();
    }
});

/* =====================================================================
   WEATHER MODEL
   A small data layer that normalises raw API responses into clean,
   reusable objects. Keeps the rest of the app decoupled from the API.
   ===================================================================== */

const WeatherModel = {

    /* Normalise the current-weather response */
    mapCurrent(data) {
        return {
            city: data.name,
            country: data.sys?.country || "",
            temperature: Math.round(data.main.temp),
            feelsLike: Math.round(data.main.feels_like),
            humidity: data.main.humidity,
            pressure: data.main.pressure,
            windSpeed: data.wind.speed,
            description: data.weather[0].description,
            main: data.weather[0].main,
            icon: data.weather[0].icon,
            sunrise: data.sys?.sunrise,
            sunset: data.sys?.sunset
        };
    },

    /* Build daily forecast from the 3-hourly forecast list */
    mapDaily(list) {
        const byDay = {};

        list.forEach(item => {
            const dayKey = item.dt_txt.split(" ")[0];
            if (!byDay[dayKey]) {
                byDay[dayKey] = {
                    date: dayKey,
                    temps: [],
                    icons: [],
                    mains: []
                };
            }
            byDay[dayKey].temps.push(item.main.temp);
            byDay[dayKey].icons.push(item.weather[0].icon);
            byDay[dayKey].mains.push(item.weather[0].main);
        });

        return Object.values(byDay).map(day => {
            const mode = arr => arr.sort((a, b) =>
                arr.filter(v => v === a).length -
                arr.filter(v => v === b).length
            ).pop();

            return {
                date: day.date,
                tempMin: Math.round(Math.min(...day.temps)),
                tempMax: Math.round(Math.max(...day.temps)),
                icon: mode(day.icons),
                main: mode(day.mains)
            };
        });
    },

    /* Build hourly forecast (next N entries, 3h apart) */
    mapHourly(list, count = 5) {
        return list.slice(0, count).map(item => ({
            time: item.dt_txt,
            temperature: Math.round(item.main.temp),
            icon: item.weather[0].icon,
            main: item.weather[0].main
        }));
    },

    /* Derive simple trend stats for the temperature chart */
    getTrends(daily) {
        const temps = daily.map(d => d.tempMax);
        if (temps.length === 0) return null;

        const avg = Math.round(temps.reduce((a, b) => a + b, 0) / temps.length);
        const peak = Math.max(...temps);
        const low = Math.min(...temps);

        let direction = "steady";
        if (temps.length > 1) {
            const diff = temps[temps.length - 1] - temps[0];
            if (diff > 1) direction = "warming";
            else if (diff < -1) direction = "cooling";
        }

        return { avg, peak, low, direction };
    }
};

/* SEARCH BUTTON */
document.getElementById("searchBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    clearSuggestions();
    getWeather();
});

/* DATE & TIME */
function updateDateTime() {
    const now = new Date();
    document.getElementById("date").innerHTML =
        now.toLocaleDateString("en-IN", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    document.getElementById("time").innerHTML =
        now.toLocaleTimeString("en-IN");
}

updateDateTime();
setInterval(updateDateTime, 1000);

/* CURRENT WEATHER */
async function getWeather() {
    const cityInput = document.getElementById("cityInput").value.trim();
    const city = document.getElementById("city");
    const temp = document.getElementById("temp");
    const humidity = document.getElementById("humidity");
    const wind = document.getElementById("wind");
    const pressure = document.getElementById("pressure");
    const description = document.getElementById("description");
    const error = document.getElementById("error");

    if (cityInput === "") {
        error.innerHTML = "Enter City Name";
        return;
    }

    try {
        const response = await fetch(
            `https://api.openweathermap.org/data/2.5/weather?q=${cityInput}&appid=${apiKey}&units=${currentUnit}`
        );

        if (!response.ok) {
            throw new Error("City Not Found");
        }

        const raw = await response.json();
        const w = WeatherModel.mapCurrent(raw);

        currentCity = w.city;

        city.innerHTML = w.city + (w.country ? `, ${w.country}` : "");
        temp.innerHTML = w.temperature + (currentUnit === "metric" ? "°C" : "°F");
        humidity.innerHTML = w.humidity + "%";
        wind.innerHTML = w.windSpeed + " km/h";
        pressure.innerHTML = w.pressure + " hPa";
        document.getElementById("weatherName").innerHTML = w.main;
        description.innerHTML = w.description;

        setWeatherIcon(w.main);

        error.innerHTML = "";

        document.getElementById("details").style.display = "flex";
        document.getElementById("forecastHourly").style.display = "block";
        document.getElementById("forecastDay").style.display = "block";
        document.getElementById("trends").style.display = "block";

        getForecast(cityInput);
        getHourlyForecast(cityInput);

    } catch (err) {
        error.innerHTML = err.message;
        city.innerHTML = "Weather App";
        temp.innerHTML = "--°C";
        humidity.innerHTML = "--%";
        wind.innerHTML = "-- km/h";
        pressure.innerHTML = "-- hPa";
        description.innerHTML = "";
        weatherIcon.src = "image/cloud.png";
        document.getElementById("details").style.display = "none";
        document.getElementById("forecastDay").style.display = "none";
        document.getElementById("forecastHourly").style.display = "none";
        document.getElementById("trends").style.display = "none";
        document.getElementById("forecast_day").innerHTML = "";
        document.getElementById("forecast_hrs").innerHTML = "";
        document.getElementById("trendsChart")?.remove();
    }
}

function setWeatherIcon(weatherMain) {
    switch (weatherMain) {
        case "Clear":
            weatherIcon.src = "image/clear.png";
            break;
        case "Clouds":
            weatherIcon.src = "image/cloud.png";
            break;
        case "Rain":
        case "Drizzle":
            weatherIcon.src = "image/rain.png";
            break;
        case "Mist":
        case "Fog":
        case "Haze":
            weatherIcon.src = "image/mist.png";
            break;
        default:
            weatherIcon.src = "image/cloud.png";
    }
}

/* 5-DAY FORECAST */
async function getForecast(cityName) {
    try {
        const response = await fetch(
            `https://api.openweathermap.org/data/2.5/forecast?q=${cityName}&appid=${apiKey}&units=${currentUnit}`
        );
        const data = await response.json();

        const daily = WeatherModel.mapDaily(data.list);
        const forecast = document.getElementById("forecast_day");
        forecast.innerHTML = "";

        daily.slice(0, 5).forEach((day, index) => {
            const date = new Date(day.date);
            let dayName = date.toLocaleDateString("en-US", { weekday: "long" });
            if (index === 0) dayName = "Today";
            else if (index === 1) dayName = "Tomorrow";

            forecast.innerHTML += `
                <div class="forecast-row">
                    <div class="forecast-date">
                        ${date.getDate()}
                        ${date.toLocaleString("en-US", { month: "short" })}
                        ${dayName}
                    </div>
                    <div class="forecast-icon">
                        <img src="https://openweathermap.org/img/wn/${day.icon}@2x.png">
                    </div>
                    <div class="forecast-temp">
                        ${day.tempMin}° / ${day.tempMax}°
                    </div>
                </div>
            `;
        });

        renderTrends(daily);

    } catch (error) {
        console.log(error);
    }
}

/* 5-HOUR FORECAST */
async function getHourlyForecast(cityName) {
    try {
        const response = await fetch(
            `https://api.openweathermap.org/data/2.5/forecast?q=${cityName}&appid=${apiKey}&units=${currentUnit}`
        );
        const data = await response.json();

        const hourly = WeatherModel.mapHourly(data.list, 5);
        const Forecast = document.getElementById("forecast_hrs");
        Forecast.innerHTML = "";

        hourly.forEach(item => {
            const time = new Date(item.time).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit"
            });

            Forecast.innerHTML += `
                <div class="hour-card">
                    <h4>${time}</h4>
                    <img src="https://openweathermap.org/img/wn/${item.icon}@2x.png">
                    <h3>${item.temperature}
                    ${currentUnit === "metric" ? "°C" : "°F"}</h3>
                    <p>${item.main}</p>
                </div>
            `;
        });

    } catch (error) {
        console.log(error);
        document.getElementById("forecast_hrs").innerHTML =
            "<p>Forecast unavailable</p>";
    }
}


/* CELSIUS / FAHRENHEIT TOGGLE */
const celsiusBtn = document.getElementById("celsiusBtn");
const fahrenheitBtn = document.getElementById("fahrenheitBtn");

celsiusBtn.addEventListener("click", () => {
    currentUnit = "metric";
    celsiusBtn.classList.add("active");
    fahrenheitBtn.classList.remove("active");
    if (currentCity) {
        document.getElementById("cityInput").value = currentCity;
        getWeather();
    }
});

fahrenheitBtn.addEventListener("click", () => {
    currentUnit = "imperial";
    fahrenheitBtn.classList.add("active");
    celsiusBtn.classList.remove("active");
    if (currentCity) {
        document.getElementById("cityInput").value = currentCity;
        getWeather();
    }
});

/* LOCATION BUTTON */
const locationBtn = document.getElementById("locationBtn");

locationBtn.addEventListener("click", () => {

    const city = document.getElementById("cityInput").value.trim();

    if (city === "") {
        alert("Please enter a city name.");
        return;
    }

    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(city)}`;

    window.open(mapUrl, "_blank");

});

/* FORECAST BY COORDINATES */
async function getForecastByCoords(lat, lon) {
    try {
        const response = await fetch(
            `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${apiKey}&units=${currentUnit}`
        );
        const data = await response.json();
        const daily = WeatherModel.mapDaily(data.list);
        const forecast = document.getElementById("forecast_day");
        forecast.innerHTML = "";

        daily.slice(0, 5).forEach((day, index) => {
            const date = new Date(day.date);
            let dayName = date.toLocaleDateString("en-US", { weekday: "long" });
            if (index === 0) dayName = "Today";
            else if (index === 1) dayName = "Tomorrow";

            forecast.innerHTML += `
                <div class="forecast-row">
                    <div class="forecast-date">
                        ${date.getDate()}
                        ${date.toLocaleString("en-US", { month: "short" })}
                        ${dayName}
                    </div>
                    <div class="forecast-icon">
                        <img src="https://openweathermap.org/img/wn/${day.icon}@2x.png">
                    </div>
                    <div class="forecast-temp">
                        ${day.tempMin}° / ${day.tempMax}°
                    </div>
                </div>
            `;
        });

        renderTrends(daily);
    } catch (error) {
        console.log(error);
    }
}

/* HOURLY FORECAST BY COORDINATES */
async function getHourlyForecastByCoords(lat, lon) {
    try {
        const response = await fetch(
            `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${apiKey}&units=${currentUnit}`
        );
        const data = await response.json();
        const hourly = WeatherModel.mapHourly(data.list, 5);
        const Forecast = document.getElementById("forecast_hrs");
        Forecast.innerHTML = "";

        hourly.forEach(item => {
            const time = new Date(item.time).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit"
            });

            Forecast.innerHTML += `
                <div class="hour-card">
                    <h4>${time}</h4>
                    <img src="https://openweathermap.org/img/wn/${item.icon}@2x.png">
                    <h3>${item.temperature}
                    ${currentUnit === "metric" ? "°C" : "°F"}</h3>
                    <p>${item.main}</p>
                </div>
            `;
        });
    } catch (error) {
        console.log(error);
        document.getElementById("forecast_hrs").innerHTML =
            "<p>Forecast unavailable</p>";
    }
}
