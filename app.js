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

  const fullName = document.getElementById("fullName").value.trim() || "Водитель Tulpar";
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
window.startRent = async function (carId) {
  const user = JSON.parse(localStorage.getItem("cs_current_user"));
  if (!user || !user.is_verified || !user.driver_license) {
    alert("Сначала подтвердите водительское удостоверение во вкладке «Профиль и ВУ».");
    document.querySelector('[data-view="profileView"]')?.click();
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

  // Автоматически открываем вкладку «Мои поездки и чеки», где тикает таймер
  const tripsTab = document.querySelector('[data-view="tripsView"]') || document.querySelectorAll(".nav-tab")[1];
  if (tripsTab) tripsTab.click();
};

async function syncActiveTrip(userId) {
  clearInterval(tripInterval);
  const { data: trips, error } = await db
    .from("bookings")
    .select("*, cars(brand, model, plate_number, price_per_min, fuel_level)")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("booking_id", { ascending: false })
    .limit(1);

  if (error) {
    console.error("Ошибка загрузки активной поездки:", error);
    return;
  }

  const trip = trips && trips[0] ? trips[0] : null;
  activeTripData = trip;
  const banner = document.getElementById("activeTripBanner");
  if (!banner) return;

  if (!trip || !trip.cars) {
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
// ==================== НОВОГОДНИЙ СНЕГ ====================
(function initSnow() {
  const canvas = document.getElementById("snowCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  let snowEnabled = true;
  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  window.addEventListener("resize", () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  const flakesCount = window.innerWidth < 600 ? 45 : 85;
  const flakes = Array.from({ length: flakesCount }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: Math.random() * 2.5 + 1,
    speedY: Math.random() * 1.1 + 0.4,
    drift: Math.random() * 0.6 - 0.3,
    opacity: Math.random() * 0.5 + 0.3
  }));

  function draw() {
    ctx.clearRect(0, 0, width, height);
    if (snowEnabled) {
      for (const f of flakes) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(224, 242, 254, ${f.opacity})`;
        ctx.fill();

        f.y += f.speedY;
        f.x += f.drift + Math.sin(f.y * 0.015) * 0.3;

        if (f.y > height) {
          f.y = -5;
          f.x = Math.random() * width;
        }
        if (f.x > width) f.x = 0;
        if (f.x < 0) f.x = width;
      }
    }
    requestAnimationFrame(draw);
  }

  draw();

  const toggleBtn = document.getElementById("snowToggleBtn");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      snowEnabled = !snowEnabled;
      toggleBtn.style.opacity = snowEnabled ? "1" : "0.45";
    });
  }
})();
// ==================== БАНКОВСКАЯ КАРТА И ОПЛАТА ====================
(function initPaymentCard() {
  const cardForm = document.getElementById("cardForm");
  if (!cardForm) return;

  const numInput = document.getElementById("cardNumberInput");
  const expInput = document.getElementById("cardExpiryInput");
  const cvvInput = document.getElementById("cardCvvInput");
  const holderInput = document.getElementById("cardHolderInput");
  const cardError = document.getElementById("cardError");
  const cardSuccess = document.getElementById("cardSuccess");

  const previewNum = document.getElementById("cardPreviewNumber");
  const previewExp = document.getElementById("cardPreviewExpiry");
  const previewHolder = document.getElementById("cardPreviewHolder");
  const brandLabel = document.getElementById("cardBrandLabel");

  const savedDisplay = document.getElementById("savedCardDisplay");
  const savedMask = document.getElementById("savedCardMask");
  const savedBrand = document.getElementById("savedCardBrand");
  const removeBtn = document.getElementById("removeCardBtn");

  function detectBrand(digits) {
    if (digits.startsWith("4400") || digits.startsWith("5169")) return "KASPI GOLD";
    if (digits.startsWith("4")) return "VISA";
    if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return "MASTERCARD";
    return "CARD";
  }

  function luhnCheck(digits) {
    let sum = 0;
    let alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = parseInt(digits[i], 10);
      if (alt) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  function renderSavedCard() {
    const saved = JSON.parse(localStorage.getItem("tulpar_card") || "null");
    if (saved) {
      savedMask.textContent = `•••• ${saved.last4}`;
      savedBrand.textContent = saved.brand;
      savedDisplay.classList.remove("hidden");
    } else {
      savedDisplay.classList.add("hidden");
    }
  }

  numInput.addEventListener("input", () => {
    const digits = numInput.value.replace(/\D/g, "").slice(0, 16);
    numInput.value = digits.replace(/(.{4})/g, "$1 ").trim();
    previewNum.textContent = numInput.value || "•••• •••• •••• ••••";
    brandLabel.textContent = detectBrand(digits);
  });

  expInput.addEventListener("input", () => {
    const digits = expInput.value.replace(/\D/g, "").slice(0, 4);
    expInput.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
    previewExp.textContent = expInput.value || "MM/YY";
  });

  holderInput.addEventListener("input", () => {
    previewHolder.textContent = holderInput.value.toUpperCase() || "CARDHOLDER NAME";
  });

  cardForm.addEventListener("submit", (e) => {
    e.preventDefault();
    cardError.textContent = "";
    cardSuccess.textContent = "";

    const digits = numInput.value.replace(/\D/g, "");
    const cvv = cvvInput.value.replace(/\D/g, "");
    const exp = expInput.value;

    if (digits.length !== 16) {
      cardError.textContent = "Некорректный номер карты (проверьте 16 цифр).";
      return;
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(exp)) {
      cardError.textContent = "Укажите срок действия в формате MM/YY.";
      return;
    }
    if (cvv.length !== 3) {
      cardError.textContent = "CVV должен содержать 3 цифры.";
      return;
    }

    localStorage.setItem(
      "tulpar_card",
      JSON.stringify({
        last4: digits.slice(-4),
        brand: detectBrand(digits),
        expiry: exp
      })
    );

    cvvInput.value = "";
    numInput.value = "";
    cardSuccess.textContent = "Карта успешно зарегистрирована! Теперь доступна аренда авто.";
    renderSavedCard();
  });

  if (removeBtn) {
    removeBtn.addEventListener("click", () => {
      localStorage.removeItem("tulpar_card");
      renderSavedCard();
    });
  }

  renderSavedCard();
})();

// Перехват нажатия "Забронировать": проверяем, привязана ли карта
document.addEventListener(
  "click",
  (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const label = btn.textContent.trim();
    const isBookBtn = ["Забронировать", "Брондау", "Book Now"].includes(label);
    if (!isBookBtn) return;

    const savedCard = JSON.parse(localStorage.getItem("tulpar_card") || "null");
    if (!savedCard) {
      e.stopImmediatePropagation();
      e.preventDefault();
      alert("Сначала привяжите банковскую карту во вкладке «Профиль и ВУ», чтобы оплачивать аренду.");
    }
  },
  true
);
// ==================== ДИСПЕТЧЕРСКАЯ (ЖУРНАЛ АРЕНДЫ) ====================
async function loadDispatchLog() {
  const tbody = document.getElementById("dispatchTableBody");
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="6">Загрузка...</td></tr>`;

  try {
    const [bookingsRes, usersRes, carsRes] = await Promise.all([
      db.from("bookings").select("*").order("booking_id", { ascending: false }),
      db.from("users").select("*"),
      db.from("cars").select("*")
    ]);

    if (bookingsRes.error) throw bookingsRes.error;

    const usersMap = {};
    (usersRes.data || []).forEach((u) => {
      const uid = u.user_id ?? u.id;
      usersMap[uid] = u;
    });

    const carsMap = {};
    (carsRes.data || []).forEach((c) => {
      const cid = c.car_id ?? c.id;
      carsMap[cid] = c;
    });

    const rows = bookingsRes.data || [];
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="6">Пока нет записей об аренде.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((b) => {
        const u = usersMap[b.user_id] || {};
        const c = carsMap[b.car_id] || {};
        const userName = u.full_name || u.email || `User #${b.user_id}`;
        const userMeta = [u.iin ? `ИИН: ${u.iin}` : "", u.license_number ? `ВУ: ${u.license_number}` : ""]
          .filter(Boolean)
          .join(" • ");
        const carTitle = c.brand ? `${c.brand} ${c.model}` : `Car #${b.car_id}`;
        const plate = c.plate_number || "—";
        const startStr = b.start_time ? new Date(b.start_time).toLocaleString("ru-RU") : "—";
        const isActive = b.status === "active";
        const statusHtml = isActive
          ? `<span class="badge-active">Активна</span>`
          : `<span class="badge-done">Завершена</span>`;
        const costStr = b.total_cost ? `${Number(b.total_cost).toFixed(0)} ₸` : "В пути";

        return `
          <tr>
            <td>#${b.booking_id}</td>
            <td>
              <strong>${userName}</strong>
              ${userMeta ? `<div style="font-size:0.78rem;color:#94a3b8;">${userMeta}</div>` : ""}
            </td>
            <td>
              <strong>${carTitle}</strong>
              <div style="font-size:0.78rem;color:#94a3b8;">${plate}</div>
            </td>
            <td>${startStr}</td>
            <td>${statusHtml}</td>
            <td><strong>${costStr}</strong></td>
          </tr>
        `;
      })
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:#f87171;">Ошибка загрузки: ${err.message}</td></tr>`;
  }
}

document.addEventListener("click", (e) => {
  const tab = e.target.closest('[data-view="dispatchView"]');
  const refresh = e.target.closest("#refreshDispatchBtn");
  if (tab || refresh) {
    loadDispatchLog();
  }
});
// ==================== ПРИВЕТСТВЕННЫЙ ПРОМОКОД (-20% НА 1-Ю ПОЕЗДКУ) ====================
const WELCOME_PROMO_CODE = "TULPAR20";
const WELCOME_DISCOUNT_RATE = 0.20;

async function syncWelcomePromoState() {
  const banner = document.getElementById("welcomePromoBanner");
  if (!banner) return;

  try {
    const { data: authData } = await db.auth.getUser();
    const authUser = authData?.user;
    const savedUser = JSON.parse(localStorage.getItem("tulpar_user") || "null");
    const email = authUser?.email || savedUser?.email;

    if (!email) {
      banner.classList.add("hidden");
      return;
    }

    const { data: uRow } = await db
      .from("users")
      .select("user_id, id")
      .eq("email", email)
      .maybeSingle();

    const uid = uRow?.user_id ?? uRow?.id ?? savedUser?.user_id ?? savedUser?.id;
    if (!uid) return;

    const { data: userBookings } = await db
      .from("bookings")
      .select("booking_id, status")
      .eq("user_id", uid);

    const hasPastTrips = (userBookings || []).length > 0;
    const promoClaimed = localStorage.getItem(`tulpar_promo_used_${uid}`) === "1";

    if (!hasPastTrips && !promoClaimed) {
      banner.classList.remove("hidden");
      window.tulparFirstRideDiscount = true;
    } else {
      banner.classList.add("hidden");
      window.tulparFirstRideDiscount = false;
    }
  } catch (err) {
    console.warn("Promo check skipped:", err.message);
  }
}

document.addEventListener("click", (e) => {
  const copyBtn = e.target.closest("#copyPromoBtn");
  if (copyBtn) {
    navigator.clipboard?.writeText(WELCOME_PROMO_CODE);
    copyBtn.textContent = "Скопировано ✓";
    setTimeout(() => {
      copyBtn.textContent = "Скопировать";
    }, 2000);
  }
});

// Перехват завершения поездки для применения 20% скидки на 1-ю поездку
const origFetch = window.fetch;
window.fetch = async function (...args) {
  const [url, options] = args;
  if (
    typeof url === "string" &&
    url.includes("/rest/v1/bookings") &&
    options?.method === "PATCH" &&
    typeof options.body === "string" &&
    options.body.includes('"completed"') &&
    window.tulparFirstRideDiscount
  ) {
    try {
      const payload = JSON.parse(options.body);
      if (payload.total_cost && Number(payload.total_cost) > 0) {
        payload.total_cost = Math.round(Number(payload.total_cost) * (1 - WELCOME_DISCOUNT_RATE));
        options.body = JSON.stringify(payload);
        window.tulparFirstRideDiscount = false;
        const banner = document.getElementById("welcomePromoBanner");
        if (banner) banner.classList.add("hidden");
      }
    } catch (_) {}
  }
  return origFetch.apply(this, args);
};

setTimeout(syncWelcomePromoState, 800); 
// ==================== МУЛЬТИЯЗЫЧНОСТЬ (KZ / RU / EN) ====================
const DICT = {
  ru: {
    "Автопарк": "Автопарк",
    "Мои поездки и чеки": "Мои поездки и чеки",
    "Профиль и ВУ": "Профиль и ВУ",
    "Диспетчерская": "Диспетчерская",
    "Журнал аренды автопарка": "Журнал аренды автопарка",
    "Обновить": "Обновить",
    "Клиент": "Клиент",
    "Автомобиль": "Автомобиль",
    "Начало": "Начало",
    "Статус": "Статус",
    "Сумма": "Сумма",
    "Активна": "Активна",
    "Завершена": "Завершена",
    "В пути": "В пути",
    "Бонус за регистрацию!": "Бонус за регистрацию!",
    "на первую поездку активирован": "на первую поездку активирован",
    "Скопировать": "Скопировать",
    "Скопировано ✓": "Скопировано ✓",
    "История поездок и платежей": "История поездок и платежей",
    "(Оплачено)": "(Оплачено)",
    "Завершено:": "Завершено:",
    "Длительность:": "Длительность:",
    "мин": "мин",
    "Способ: Банковская карта": "Способ: Банковская карта",
    "Способ:": "Способ:",
    "Банковская карта": "Банковская карта",
    "Все классы": "Все классы",
    "Доступен": "Доступен",
    "Занят": "Занят",
    "На ТО": "На ТО",
    "Госномер:": "Госномер:",
    "Топливо:": "Топливо:",
    "/ мин": "/ мин",
    "Забронировать": "Забронировать",
    "На обслуживании": "На обслуживании",
    "Недоступно": "Недоступно",
    "Выйти": "Выйти",
    "Вход": "Вход",
    "Регистрация": "Регистрация",
    "Войти": "Войти",
    "Создать аккаунт": "Создать аккаунт",
    "Войти через Google": "Войти через Google",
    "Активная поездка": "Активная поездка",
    "Завершить поездку": "Завершить поездку",
    "История поездок": "История поездок",
    "ВУ:": "ВУ:",
    "не указано": "не указано",
    "Сохранить профиль": "Сохранить профиль",
    "Данные водителя": "Данные водителя",
    "Контакт:": "Контакт:",
    "Провайдер:": "Провайдер:",
    "Номер водительского удостоверения (ВУ)": "Номер водительского удостоверения (ВУ)",
    "Сохранить и подтвердить ВУ": "Сохранить и подтвердить ВУ",
    "Способ оплаты": "Способ оплаты",
    "Привязать карту": "Привязать карту",
    "Удалить": "Удалить"
  },
  kk: {
    "Автопарк": "Автопарк",
    "Мои поездки и чеки": "Менің сапарларым мен чектер",
    "Профиль и ВУ": "Профиль және жүргізуші куәлігі",
    "Диспетчерская": "Диспетчерлік",
    "Журнал аренды автопарка": "Автопаркті жалға алу журналы",
    "Обновить": "Жаңарту",
    "Клиент": "Клиент",
    "Автомобиль": "Автокөлік",
    "Начало": "Басталуы",
    "Статус": "Мәртебесі",
    "Сумма": "Сомасы",
    "Активна": "Белсенді",
    "Завершена": "Аяқталды",
    "В пути": "Жолда",
    "Бонус за регистрацию!": "Тіркелгеніңіз үшін бонус!",
    "на первую поездку активирован": "алғашқы сапарға белсендірілді",
    "Скопировать": "Көшіру",
    "Скопировано ✓": "Көшірілді ✓",
    "История поездок и платежей": "Сапарлар мен төлемдер тарихы",
    "(Оплачено)": "(Төленді)",
    "Завершено:": "Аяқталды:",
    "Длительность:": "Ұзақтығы:",
    "мин": "мин",
    "Способ: Банковская карта": "Тәсілі: Банк картасы",
    "Способ:": "Тәсілі:",
    "Банковская карта": "Банк картасы",
    "Все классы": "Барлық санаттар",
    "Доступен": "Қолжетімді",
    "Занят": "Бос емес",
    "На ТО": "Тех. қызметте",
    "Госномер:": "Мем. нөмір:",
    "Топливо:": "Жанармай:",
    "/ мин": "/ мин",
    "Забронировать": "Брондау",
    "На обслуживании": "Қызмет көрсетуде",
    "Недоступно": "Қолжетімсіз",
    "Выйти": "Шығу",
    "Вход": "Кіру",
    "Регистрация": "Тіркелу",
    "Войти": "Кіру",
    "Создать аккаунт": "Аккаунт ашу",
    "Войти через Google": "Google арқылы кіру",
    "Активная поездка": "Белсенді сапар",
    "Завершить поездку": "Сапарды аяқтау",
    "История поездок": "Сапарлар тарихы",
    "ВУ:": "Куәлік:",
    "не указано": "енгізілмеген",
    "Сохранить профиль": "Профильді сақтау",
    "Данные водителя": "Жүргізуші деректері",
    "Контакт:": "Байланыс:",
    "Провайдер:": "Провайдер:",
    "Номер водительского удостоверения (ВУ)": "Жүргізуші куәлігінің нөмірі",
    "Сохранить и подтвердить ВУ": "Куәлікті сақтау және растау",
    "Способ оплаты": "Төлем әдісі",
    "Привязать карту": "Картаны тіркеу",
    "Удалить": "Өшіру"
  },
  en: {
    "Автопарк": "Fleet",
    "Мои поездки и чеки": "My Rides & Receipts",
    "Профиль и ВУ": "Profile & License",
    "Диспетчерская": "Dispatch",
    "Журнал аренды автопарка": "Fleet Rental Log",
    "Обновить": "Refresh",
    "Клиент": "Client",
    "Автомобиль": "Vehicle",
    "Начало": "Start Time",
    "Статус": "Status",
    "Сумма": "Total",
    "Активна": "Active",
    "Завершена": "Completed",
    "В пути": "In Progress",
    "Бонус за регистрацию!": "Sign-up Bonus!",
    "на первую поездку активирован": "activated for your first ride",
    "Скопировать": "Copy",
    "Скопировано ✓": "Copied ✓",
    "История поездок и платежей": "Ride & Payment History",
    "(Оплачено)": "(Paid)",
    "Завершено:": "Completed:",
    "Длительность:": "Duration:",
    "мин": "min",
    "Способ: Банковская карта": "Method: Bank Card",
    "Способ:": "Method:",
    "Банковская карта": "Bank Card",
    "Все классы": "All Classes",
    "Доступен": "Available",
    "Занят": "Booked",
    "На ТО": "Maintenance",
    "Госномер:": "Plate:",
    "Топливо:": "Fuel:",
    "/ мин": "/ min",
    "Забронировать": "Book Now",
    "На обслуживании": "In Service",
    "Недоступно": "Unavailable",
    "Выйти": "Log out",
    "Вход": "Sign In",
    "Регистрация": "Sign Up",
    "Войти": "Sign In",
    "Создать аккаунт": "Create Account",
    "Войти через Google": "Continue with Google",
    "Активная поездка": "Active Ride",
    "Завершить поездку": "Finish Ride",
    "История поездок": "Ride History",
    "ВУ:": "DL:",
    "не указано": "missing",
    "Сохранить профиль": "Save Profile",
    "Данные водителя": "Driver Details",
    "Контакт:": "Contact:",
    "Провайдер:": "Provider:",
    "Номер водительского удостоверения (ВУ)": "Driver's License Number",
    "Сохранить и подтвердить ВУ": "Save & Verify License",
    "Способ оплаты": "Payment Method",
    "Привязать карту": "Link Card",
    "Удалить": "Remove"
  }
}; 

let currentLang = localStorage.getItem("tulpar_lang") || "ru";

function translateDOM(lang) {
  const targetMap = DICT[lang] || DICT.ru;

  const reverseToRu = {};
  Object.values(DICT).forEach((langObj) => {
    Object.entries(langObj).forEach(([ruKey, translatedVal]) => {
      reverseToRu[translatedVal] = ruKey;
    });
  });

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
  let node;
  while ((node = walker.nextNode())) {
    const raw = node.nodeValue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const ruKey = reverseToRu[trimmed];
    if (ruKey && targetMap[ruKey]) {
      node.nodeValue = raw.replace(trimmed, targetMap[ruKey]);
      continue;
    }

    for (const [anyPhrase, baseRu] of Object.entries(reverseToRu)) {
      if (trimmed.includes(anyPhrase) && targetMap[baseRu]) {
        node.nodeValue = raw.replace(anyPhrase, targetMap[baseRu]);
        break;
      }
    }
  }

  if (typeof PLACEHOLDERS !== "undefined") {
    document.querySelectorAll("input[placeholder]").forEach((inp) => {
      if (!inp.dataset.origPh) inp.dataset.origPh = inp.placeholder;
      const phMap = PLACEHOLDERS[lang] || PLACEHOLDERS.ru;
      if (phMap && phMap[inp.dataset.origPh]) {
        inp.placeholder = phMap[inp.dataset.origPh];
      }
    });
  }
}

function applyLanguage(lang) {
  if (!DICT[lang]) lang = "ru";
  currentLang = lang;
  localStorage.setItem("tulpar_lang", lang);
  document.documentElement.lang = lang;

  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lang === lang);
  });

  translateDOM(lang);
}

const domObserver = new MutationObserver(() => {
  if (currentLang !== "ru") {
    domObserver.disconnect();
    translateDOM(currentLang);
    domObserver.observe(document.body, { childList: true, subtree: true });
  }
});
domObserver.observe(document.body, { childList: true, subtree: true });

document.querySelectorAll(".lang-btn").forEach((btn) => {
  btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
});

applyLanguage(currentLang);