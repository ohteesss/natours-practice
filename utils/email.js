const nodemailer = require('nodemailer');
// const pug = require('pug');

module.exports = class Email {
  constructor(user, url) {
    this.to = user.email;
    this.firstName = user.name.split(' ')[0];
    this.url = url;
    this.from = `Oluwatobi Samuel <${process.env.EMAIL_FROM}>`;
  }

  newTransport() {
    if (process.env.NODE_ENV === 'production') {
      return nodemailer.createTransport({
        service: 'SendGrid',
        auth: {
          user: process.env.SENDGRID_USERNAME,
          pass: process.env.SENDGRID_PASSWORD,
        },
      });
    }
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,

      port: process.env.EMAIL_PORT,
      auth: {
        user: process.env.EMAIL_USERNAME,

        pass: process.env.EMAIL_PASSWORD,
      },
    });
  }

  async send(message, subject) {
    // 1) Render  HTML based on a pug template
    // const html = pug.renderFile(`${__dirname}/../views/email/${template}.pug`);

    // 2) Define email options
    const mailOptions = {
      from: this.from,
      to: this.to,
      subject,
      // html,
      text: message,
    };

    // 3) Create a transport and send email
    await this.newTransport().sendMail(mailOptions);
  }

  async sendOTP(OTP) {
    const message = `Hey ${this.to} \n This is your verification OTP: ${OTP} , expires in 1 minute.`;

    await this.newTransport().sendMail(message, `Verification OTP: ${OTP}`);
  }

  async sendWelcome() {
    await this.send('welcome', 'Welcome to the Natours Family!');
  }
};
