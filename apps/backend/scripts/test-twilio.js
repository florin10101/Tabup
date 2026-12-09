const twilio = require('twilio');

// Replace with your actual Twilio Auth Token
const authToken = process.env.TWILIO_AUTH_TOKEN || 'your_twilio_auth_token';
const url = 'https://receiptly-8440b.web.app/api/webhooks/twilio';

// Match the exact key-value pairs from your webhook payload
const params = {
  MessageSid: 'SMf1a7f914796027490e2fa2a01ee9b342',
  AccountSid: process.env.TWILIO_ACCOUNT_SID || 'your_twilio_account_sid',
  From: '+94766679114',
  To: '+18782348962',
  Body: 'add a mileage reimbursement from 45 butker ave in Hinsdale NH to 97 walnut st 06770. Make it a round trip. Make the date for today',
  NumMedia: '0'
};

async function sendTestWebhook() {
  // 1. Generate the valid Twilio signature
  const signature = twilio.getExpectedTwilioSignature(authToken, url, params);
  console.log('Generated X-Twilio-Signature:', signature);

  // 2. Format parameters as application/x-www-form-urlencoded string
  const formBody = new URLSearchParams(params).toString();

  try {
    console.log('Sending webhook request to:', url);
    
    // 3. Send the POST request using native Node.js fetch
    const response = await fetch("http://localhost:8000/api/webhooks/twilio", {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': signature
      },
      body: formBody
    });

    const responseText = await response.text();
    console.log(`\nResponse Status: ${response.status} ${response.statusText}`);
    console.log('Response Body:', responseText);
  } catch (error) {
    console.error('Error sending webhook request:', error);
  }
}

sendTestWebhook();