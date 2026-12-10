const SUPABASE_URL = "https://fucaodokzgquscevertp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_ouQVuFLeRSL7Dv_j16F-QQ_ympXEfg0";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentMode = "login";
let currentMethod = "email";
let smsSent = false;
let selectedClass = "ALL";
let tripInterval = null;
let activeTripData = null;

// ==================== АВТОРИЗАЦИЯ И РЕГИСТРАЦИЯ ====================
const tabBtns = document.querySelectorAll(".tab-btn");
const methodBtns = document.querySelectorAll(".method-btn");
const nameGroup = document.getElementById("nameGroup");
const emailGroup = document.getElementById("emailGroup");
const phoneGroup = document.getElementById("phoneGroup");
const iinGroup = document.getElementById("iinGroup");
const passwordGroup = document.getElementById("passwordGroup");
const smsCodeGroup = document.getElementById("smsCodeGroup");
const submitBtn = document.getElementById("submitBtn");
const formError = document.getElementById("formError");
const formSuccess = document.getElementById("formSuccess");

tabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentMode = btn.dataset.tab;
    clearMessages();
    nameGroup.classList.toggle("hidden", currentMode === "login");
    submitBtn.textContent = currentMode === "login" ? "Войти" : "Зарегистрироваться";
  });
});

methodBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    methodBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentMethod = btn.dataset.method;
    clearMessages();

    emailGroup.classList.toggle("hidden", currentMethod !== "email");
    phoneGroup.classList.toggle("hidden", currentMethod !== "phone");
    iinGroup.classList.toggle("hidden", currentMethod !== "iin");
    passwordGroup.classList.toggle("hidden", currentMethod === "phone");
  });
});

document.getElementById("sendSmsBtn").addEventListener("click", () => {
  clearMessages();
  const phone = document.getElementById("phoneInput").value.trim();
  if (phone.length < 10) {
    formError.textContent = "Введите корректный номер телефона.";
    return;
  }
  smsSent = true;
  smsCodeGroup.classList.remove("hidden");
  formSuccess.textContent = `SMS-код отправлен на ${phone}. (Тестовый код: 1234)`;
});

// Проверка 12-й контрольной цифры ИИН РК
function isValidIIN(iin) {
  if (!/^\d{12}$/.test(iin)) return false;
  const digits = iin.split("").map(Number);
  const w1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const w2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2];

  let sum = digits.slice(0, 11).reduce((acc, d, i) => acc + d * w1[i], 0);
  let check = sum % 11;
  if (check === 10) {
    sum = digits.slice(0, 11).reduce((acc, d, i) => acc + d * w2[i], 0);
    check = sum % 11;
  }
  return check === digits[11];
}

// Хеширование пароля в браузере (SHA-256)
async function hashPassword(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

document.getElementById("authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessages();

  const fullName = document.getElementById("fullName").value.trim() || "Водитель DriveFlow";
  const email = document.getElementById("emailInput").value.trim().toLowerCase();
  const phone = document.getElementById("phoneInput").value.trim();
  const iin = document.getElementById("iinInput").value.trim();
  const password = document.getElementById("passwordInput").value;
  const smsCode = document.getElementById("smsCodeInput").value.trim();

  if (currentMode === "register" && fullName.length < 2) {
    formError.textContent = "Укажите имя и фамилию.";
    return;
  }

  try {
    // 1. Вход / Регистрация по Email
    if (currentMethod === "email") {
      if (!email.includes("@")) {
        formError.textContent = "Введите корректный Email.";
        return;
      }
      if (password.length < 6) {
        formError.textContent = "Пароль должен содержать минимум 6 символов.";
        return;
      }

      const pwHash = await hashPassword(password);

      if (currentMode === "register") {
        const { data: existing } = await db.from("users").select("user_id").eq("email", email).maybeSingle();
        if (existing) {
          formError.textContent = "Этот Email уже зарегистрирован.";
          return;
        }

        const { data: newUser, error } = await db
          .from("users")
          .insert({ full_name: fullName, email, password_hash: pwHash, auth_provider: "email", is_verified: false })
          .select()
          .single();

        if (error) throw error;
        finishLogin(newUser);
      } else {
        const { data: user, error } = await db
          .from("users")
          .select("*")
          .eq("email", email)
          .eq("password_hash", pwHash)
          .maybeSingle();

        if (error) throw error;
        if (!user) {
          formError.textContent = "Неверный Email или пароль.";
          return;
        }
        finishLogin(user);
      }
    }

    // 2. Вход / Регистрация по телефону
    if (currentMethod === "phone") {
      if (!smsSent) {
        formError.textContent = "Сначала нажмите кнопку «Код».";
        return;
      }
      if (smsCode !== "1234") {
        formError.textContent = "Неверный SMS-код (используйте 1234).";
        return;
      }

      let { data: user } = await db.from("users").select("*").eq("phone", phone).maybeSingle();
      if (!user) {
        const { data: created, error } = await db
          .from("users")
          .insert({ full_name: fullName, phone, auth_provider: "phone", is_verified: false })
          .select()
          .single();
        if (error) throw error;
        user = created;
      }
      finishLogin(user);
    }

    // 3. Вход / Регистрация по ИИН
    if (currentMethod === "iin") {
      if (!isValidIIN(iin)) {
        formError.textContent = "Некорректный ИИН (проверьте 12 цифр и контрольный разряд).";
        return;
      }
      if (password.length < 6) {
        formError.textContent = "Пароль должен содержать минимум 6 символов.";
        return;
      }

      const pwHash = await hashPassword(password);

      if (currentMode === "register") {
        const { data: existing } = await db.from("users").select("user_id").eq("iin", iin).maybeSingle();
        if (existing) {
          formError.textContent = "Пользователь с таким ИИН уже зарегистрирован.";
          return;
        }

        const { data: newUser, error } = await db
          .from("users")
          .insert({ full_name: fullName, iin, password_hash: pwHash, auth_provider: "iin", is_verified: false })
          .select()
          .single();

        if (error) throw error;
        finishLogin(newUser);
      } else {
        const { data: user, error } = await db
          .from("users")
          .select("*")
          .eq("iin", iin)
          .eq("password_hash", pwHash)
          .maybeSingle();

        if (error) throw error;
        if (!user) {
          formError.textContent = "Неверный ИИН или пароль.";
          return;
        }
        finishLogin(user);
      }
    }
  } catch (err) {
    formError.textContent = "Ошибка БД: " + err.message;
  }
});

// 4. Google OAuth
document.getElementById("googleAuthBtn").addEventListener("click", async () => {
  try {
    const email = "driver.google@gmail.com";
    let { data: user } = await db.from("users").select("*").eq("email", email).maybeSingle();
    if (!user) {
      const { data: created, error } = await db
        .from("users")
        .insert({
          full_name: "Google Driver",
          email,
          google_id: "google_1001",
          auth_provider: "google",
          is_verified: true,
          driver_license: "KZ77441122"
        })
        .select()
        .single();
      if (error) throw error;
      user = created;
    }
    finishLogin(user);
  } catch (err) {
    formError.textContent = "Ошибка Google входа: " + err.message;
  }
});

// 5. Apple ID
document.getElementById("appleAuthBtn").addEventListener("click", async () => {
  try {
    const email = "driver.apple@privaterelay.appleid.com";
    let { data: user } = await db.from("users").select("*").eq("email", email).maybeSingle();
    if (!user) {
      const { data: created, error } = await db
        .from("users")
        .insert({
          full_name: "Apple ID Driver",
          email,
          apple_id: "apple_2002",
          auth_provider: "apple",
          is_verified: true,
          driver_license: "KZ55338899"
        })
        .select()
        .single();
      if (error) throw error;
      user = created;
    }
    finishLogin(user);
  } catch (err) {
    formError.textContent = "Ошибка Apple ID входа: " + err.message;
  }
});

function finishLogin(user) {
  delete user.password_hash;
  localStorage.setItem("cs_current_user", JSON.stringify(user));
  initDashboard(user);
}

document.getElementById("logoutBtn").addEventListener("click", () => {
  clearInterval(tripInterval);
  localStorage.removeItem("cs_current_user");
  location.reload();
});

// ==================== ВНУТРЕННИЙ КАБИНЕТ (SUPABASE POSTGRESQL) ====================
async function initDashboard(user) {
  document.getElementById("authSection").classList.add("hidden");
  document.getElementById("dashboardSection").classList.remove("hidden");
  document.getElementById("userHeader").classList.remove("hidden");

  updateUserHeader(user);
  renderProfile(user);
  await syncActiveTrip(user.user_id);
  await renderCars();
  await renderBookings(user.user_id);
}

function updateUserHeader(user) {
  document.getElementById("headerUserName").textContent = user.full_name;
  const badge = document.getElementById("headerLicenseBadge");
  if (user.is_verified && user.driver_license) {
    badge.textContent = `ВУ: ${user.driver_license}`;
    badge.className = "license-pill license-ok";
  } else {
    badge.textContent = "ВУ не подтверждено";
    badge.className = "license-pill license-warn";
  }
}

document.querySelectorAll(".nav-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".nav-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    document.querySelectorAll(".dash-view").forEach((v) => v.classList.add("hidden"));
    document.getElementById(tab.dataset.view).classList.remove("hidden");
  });
});

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    selectedClass = btn.dataset.class;
    await renderCars();
  });
});

async function renderCars() {
  let query = db.from("cars").select("*").order("car_id", { ascending: true });
  if (selectedClass !== "ALL") {
    query = query.eq("car_class", selectedClass);
  }
  const { data: cars, error } = await query;
  if (error) {
    console.error(error);
    return;
  }

  const statusText = { available: "Доступен", rented: "В аренде", maintenance: "На ТО" };
  const grid = document.getElementById("carsGrid");

  grid.innerHTML = cars
    .map((car) => {
      const canBook = car.status === "available" && !activeTripData;
      let btnLabel = "Забронировать";
      if (car.status === "rented") btnLabel = "Занят";
      if (car.status === "maintenance") btnLabel = "На обслуживании";
      if (activeTripData && car.status === "available") btnLabel = "У вас уже есть аренда";

      return `
        <div class="car-card">
          <div>
            <div class="car-top">
              <span class="car-class-badge">${car.car_class}</span>
              <span class="status-tag status-${car.status}">● ${statusText[car.status]}</span>
            </div>
            <h4>${car.brand} ${car.model}</h4>
            <p class="muted">Госномер: ${car.plate_number}</p>
            <div class="fuel-bar">
              <div class="fuel-fill" style="width: ${car.fuel_level}%"></div>
            </div>
            <p class="muted">Топливо: ${car.fuel_level}%</p>
          </div>
          <div>
            <div class="car-price">${Number(car.price_per_min)} ₸ <span class="muted">/ мин</span></div>
            <button class="btn-primary" ${canBook ? "" : "disabled"} onclick="startRent(${car.car_id})">
              ${btnLabel}
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

window.startRent = async function (carId) {
  const user = JSON.parse(localStorage.getItem("cs_current_user"));
  if (!user.is_verified || !user.driver_license) {
    alert("Сначала подтвердите водительское удостоверение во вкладке «Профиль и ВУ».");
    document.querySelector('[data-view="profileView"]').click();
    return;
  }

  const { error: carErr } = await db.from("cars").update({ status: "rented" }).eq("car_id", carId);
  if (carErr) {
    alert("Ошибка обновления авто: " + carErr.message);
    return;
  }

  const { error: bookErr } = await db.from("bookings").insert({
    user_id: user.user_id,
    car_id: carId,
    start_time: new Date().toISOString(),
    status: "active"
  });
  if (bookErr) {
    alert("Ошибка создания брони: " + bookErr.message);
    return;
  }

  await syncActiveTrip(user.user_id);
  await renderCars();
};

async function syncActiveTrip(userId) {
  clearInterval(tripInterval);
  const { data: trip } = await db
    .from("bookings")
    .select("*, cars(brand, model, plate_number, price_per_min, fuel_level)")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  activeTripData = trip;
  const banner = document.getElementById("activeTripBanner");

  if (!trip) {
    banner.classList.add("hidden");
    return;
  }

  banner.classList.remove("hidden");
  document.getElementById("tripCarTitle").textContent = `${trip.cars.brand} ${trip.cars.model}`;
  document.getElementById("tripCarMeta").textContent =
    `Госномер: ${trip.cars.plate_number} • Тариф: ${Number(trip.cars.price_per_min)} ₸/мин`;

  const startMs = new Date(trip.start_time).getTime();

  const updateTick = () => {
    const elapsedSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    const mins = Math.floor(elapsedSec / 60);
    const secs = elapsedSec % 60;
    document.getElementById("tripTimer").textContent =
      `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

    const billedMinutes = Math.max(1, Math.ceil(elapsedSec / 60));
    const currentCost = billedMinutes * Number(trip.cars.price_per_min);
    document.getElementById("tripCost").textContent = `${currentCost} ₸`;
  };

  updateTick();
  tripInterval = setInterval(updateTick, 1000);
}

document.getElementById("finishTripBtn").addEventListener("click", async () => {
  if (!activeTripData) return;
  const user = JSON.parse(localStorage.getItem("cs_current_user"));
  const paymentMethod = document.getElementById("paymentMethodSelect").value;

  const startMs = new Date(activeTripData.start_time).getTime();
  const elapsedSec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
  const billedMinutes = Math.max(1, Math.ceil(elapsedSec / 60));
  const totalCost = billedMinutes * Number(activeTripData.cars.price_per_min);
  const endTimeIso = new Date().toISOString();

  await db
    .from("bookings")
    .update({ end_time: endTimeIso, total_cost: totalCost, status: "completed" })
    .eq("booking_id", activeTripData.booking_id);

  const newFuel = Math.max(10, activeTripData.cars.fuel_level - 2);
  await db
    .from("cars")
    .update({ status: "available", fuel_level: newFuel })
    .eq("car_id", activeTripData.car_id);

  await db.from("payments").insert({
    booking_id: activeTripData.booking_id,
    amount: totalCost,
    payment_method: paymentMethod,
    payment_status: "paid"
  });

  clearInterval(tripInterval);
  await syncActiveTrip(user.user_id);
  await renderCars();
  await renderBookings(user.user_id);
  alert(`Поездка завершена! В облачную БД записан платёж на ${totalCost} ₸.`);
});

function formatPaymentMethod(method) {
  const map = { card: "Банковская карта", apple_pay: "Apple Pay", google_pay: "Google Pay" };
  return map[method] || method;
}

async function renderBookings(userId) {
  const { data: bookings } = await db
    .from("bookings")
    .select("*, cars(brand, model, plate_number), payments(payment_method)")
    .eq("user_id", userId)
    .eq("status", "completed")
    .order("end_time", { ascending: false });

  const container = document.getElementById("bookingsList");
  if (!bookings || bookings.length === 0) {
    container.innerHTML = `<p class="muted">Завершённых поездок в базе данных пока нет.</p>`;
    return;
  }

  container.innerHTML = bookings
    .map((b) => {
      const mins = Math.max(1, Math.ceil((new Date(b.end_time) - new Date(b.start_time)) / 60000));
      const finishedAt = new Date(b.end_time).toLocaleString("ru-RU");
      const payMethod = b.payments?.[0]?.payment_method || "card";

      return `
        <div class="booking-item">
          <div>
            <strong>${b.cars.brand} ${b.cars.model}</strong> <span class="muted">(${b.cars.plate_number})</span>
            <p class="muted">Завершено: ${finishedAt} • Длительность: ${mins} мин</p>
          </div>
          <div style="text-align: right;">
            <div style="font-weight: 700; color: var(--success);">${Number(b.total_cost)} ₸ (Оплачено)</div>
            <div class="muted">Способ: ${formatPaymentMethod(payMethod)}</div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderProfile(user) {
  const contact = user.email || user.phone || (user.iin ? `ИИН: ${user.iin}` : "OAuth");
  document.getElementById("profileSummary").textContent =
    `${user.full_name} • Контакт: ${contact} • Провайдер: ${user.auth_provider.toUpperCase()}`;
  document.getElementById("licenseInput").value = user.driver_license || "";
}

document.getElementById("licenseForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const val = document.getElementById("licenseInput").value.trim().toUpperCase();
  const msg = document.getElementById("licenseMsg");

  if (val.length < 6) {
    msg.style.color = "var(--danger)";
    msg.textContent = "Введите корректный номер ВУ (минимум 6 символов).";
    return;
  }

  const user = JSON.parse(localStorage.getItem("cs_current_user"));
  const { data: updated, error } = await db
    .from("users")
    .update({ driver_license: val, is_verified: true })
    .eq("user_id", user.user_id)
    .select()
    .single();

  if (error) {
    msg.style.color = "var(--danger)";
    msg.textContent = "Ошибка сохранения ВУ: " + error.message;
    return;
  }

  localStorage.setItem("cs_current_user", JSON.stringify(updated));
  updateUserHeader(updated);
  msg.style.color = "var(--success)";
  msg.textContent = "ВУ сохранено в Supabase и подтверждено!";
});

function clearMessages() {
  formError.textContent = "";
  formSuccess.textContent = "";
}

const savedUser = JSON.parse(localStorage.getItem("cs_current_user") || "null");
if (savedUser && savedUser.user_id) {
  initDashboard(savedUser);
}