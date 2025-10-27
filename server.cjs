const express = require('express');
const cors = require('cors');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const app = express();

// Middleware
app.use(cors());

// For webhook - must be before express.json()
app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.log('⚠️ Webhook secret not configured, skipping verification');
    return res.json({ received: true });
  }

  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log('✅ Received webhook event:', event.type);

  // Handle the event
  switch (event.type) {
    case 'checkout.session.completed':
      const session = event.data.object;
      console.log('Checkout completed:', session.customer_email, session.subscription);
      break;

    case 'customer.subscription.updated':
      const subscription = event.data.object;
      console.log('Subscription updated:', subscription.customer, subscription.status);
      break;

    case 'customer.subscription.deleted':
      const deletedSubscription = event.data.object;
      console.log('Subscription cancelled:', deletedSubscription.customer);
      break;

    case 'invoice.payment_failed':
      const invoice = event.data.object;
      console.log('Payment failed:', invoice.customer_email);
      break;

    default:
      console.log(`Unhandled event type ${event.type}`);
  }

  res.json({ received: true });
});

// For other routes - express.json() middleware
app.use(express.json());

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'WakeMate Stripe Proxy is running!',
    stripe_configured: !!process.env.STRIPE_SECRET_KEY,
    webhook_configured: !!process.env.STRIPE_WEBHOOK_SECRET
  });
});

// Create Checkout Session
app.post('/create-checkout-session', async (req, res) => {
  try {
    console.log('📝 Creating checkout session with:', req.body);
    
    const { priceId, userEmail, successUrl, cancelUrl } = req.body;

    if (!priceId || !userEmail) {
      console.error('❌ Missing required fields');
      return res.status(400).json({ error: 'Missing required fields: priceId, userEmail' });
    }

    if (!process.env.STRIPE_SECRET_KEY) {
      console.error('❌ STRIPE_SECRET_KEY not configured');
      return res.status(500).json({ error: 'Stripe not configured on server' });
    }

    console.log('🔑 Using Stripe Secret Key:', process.env.STRIPE_SECRET_KEY.substring(0, 20) + '...');

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      customer_email: userEmail,
      subscription_data: {
        trial_period_days: 30,
        metadata: {
          user_email: userEmail,
        },
      },
      metadata: {
        user_email: userEmail,
      },
      success_url: successUrl || 'https://your-app-url.com/success',
      cancel_url: cancelUrl || 'https://your-app-url.com/cancel',
    });

    console.log('✅ Checkout session created:', session.id);
    res.json({ sessionId: session.id, url: session.url });
  } catch (error) {
    console.error('❌ Error creating checkout session:', error);
    res.status(500).json({ error: error.message });
  }
});

// Create Customer Portal Session (for managing subscription)
app.post('/create-portal-session', async (req, res) => {
  try {
    console.log('📝 Creating portal session for:', req.body.userEmail);
    
    const { userEmail, returnUrl } = req.body;

    if (!userEmail) {
      return res.status(400).json({ error: 'Missing userEmail' });
    }

    // Find customer by email
    const customers = await stripe.customers.list({
      email: userEmail,
      limit: 1,
    });

    if (customers.data.length === 0) {
      console.error('❌ No customer found for email:', userEmail);
      return res.status(404).json({ error: 'No Stripe customer found for this email' });
    }

    const customer = customers.data[0];

    // Create portal session
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.id,
      return_url: returnUrl || 'https://your-app-url.com',
    });

    console.log('✅ Portal session created');
    res.json({ url: session.url });
  } catch (error) {
    console.error('❌ Error creating portal session:', error);
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 WakeMate Stripe Proxy running on port ${PORT}`);
  console.log('✅ Stripe Secret Key configured:', !!process.env.STRIPE_SECRET_KEY);
  console.log('✅ Webhook Secret configured:', !!process.env.STRIPE_WEBHOOK_SECRET);
});
