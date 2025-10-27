import express from "express";
import cors from "cors";
import morgan from "morgan";
import Stripe from "stripe";
import getRawBody from "raw-body";

// 🔐 Klucze Stripe — NIE zapisuj ich w pliku, tylko ustawisz w Render
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2024-06-20" });

const app = express();
app.use(morgan("tiny"));
app.use(cors({ origin: "*" }));

// JSON dla endpointów (ale NIE dla webhooków)
app.use("/create-checkout-session", express.json());

app.get("/", (_req, res) => res.send("WakeMate Stripe Proxy działa ✅"));

// 1️⃣ Endpoint tworzący sesję Checkout (subskrypcja)
app.post("/create-checkout-session", async (req, res) => {
  try {
    const { priceId, successUrl, cancelUrl, customerEmail } = req.body;

    if (!priceId || !successUrl || !cancelUrl) {
      return res.status(400).json({ error: "Missing priceId/successUrl/cancelUrl" });
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl + "?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: cancelUrl,
      customer_email: customerEmail,
      allow_promotion_codes: true
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Stripe error", details: err.message });
  }
});

// 2️⃣ Webhook odbierający zdarzenia Stripe
app.post("/webhook", async (req, res) => {
  try {
    const sig = req.headers["stripe-signature"];
    const raw = await getRawBody(req);
    const event = stripe.webhooks.constructEvent(raw, sig, process.env.STRIPE_WEBHOOK_SECRET);

    switch (event.type) {
      case "checkout.session.completed":
        console.log("✅ checkout.session.completed", event.data.object.id);
        break;
      case "invoice.payment_succeeded":
        console.log("💸 invoice.payment_succeeded");
        break;
      case "customer.subscription.deleted":
        console.log("❌ subscription canceled");
        break;
      default:
        console.log("ℹ️ event:", event.type);
    }

    res.json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err.message);
    res.status(400).send(`Webhook Error: ${err.message}`);
  }
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`✅ Stripe proxy listening on port ${PORT}`));
