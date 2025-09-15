const { promisify } = require('util');
const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const sendEmail = require('../utils/email');
const cryptoUpdate = require('../utils/cryptoUpdate');
const { formatDistanceToNowStrict } = require('date-fns');
const Email = require('../utils/email');

const ALLOWED_LOGIN_ATTEMPTS = 5;
const signToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN,
  });
};

const createSendToken = (user, statusCode, res) => {
  const token = signToken(user._id);

  const cookieOptions = {
    expires: new Date(
      //eslint-disable-next-line
      Date.now() + process.env.JWT_COOKIE_EXPIRES_IN * 24 * 60 * 60 * 1000
    ),
    httpOnly: true,
  };
  //eslint-disable-next-line
  if (process.env.NODE_ENV === 'production') cookieOptions.secure = true;
  res.cookie('jwt', token, cookieOptions);

  user.password = undefined;

  res.status(statusCode).json({
    status: 'success',
    token,
    data: {
      user,
    },
  });
};

exports.signup = catchAsync(async (req, res, next) => {
  const newUser = await User.create({
    name: req.body.name,
    email: req.body.email,
    password: req.body.password,
    passwordConfirm: req.body.passwordConfirm,
  });

  const OTP = await newUser.createVerificationToken();

  const url = `${req.protocol}://${req.get('host')}/me`;
  try {
    await new Email(newUser, url).sendOTP(OTP);

    await newUser.save({ validateBeforeSave: false });
    res.status(201).json({
      status: 'Success',
      message: 'OTP sent successfully to your mail, verify account.',
    });
  } catch (err) {
    await User.findByIdAndDelete(newUser.id);
    console.error(err);
    return next(
      new AppError(
        'There was an error sending the email. Try again later!',
        500
      )
    );
  }
});

exports.verifySignUp = catchAsync(async (req, res, next) => {
  const OTP = req.body.otp;
  const email = req.body.email;
  const encryptedOTP = cryptoUpdate(OTP);
  const user = await User.findOne({ email });
  if (!user) {
    return next(new AppError('User doesnt exist!', 404));
  }
  if (user.verified) {
    return next(new AppError('User has been verified!', 403));
  }
  if (encryptedOTP !== user.verificationOTP) {
    return next(new AppError('Wrong OTP!', 404));
  }
  if (user.OTPexpires.getTime() < Date.now()) {
    return next(new AppError('OTP has expired, try again!', 404));
  }
  user.verified = true;
  user.OTPexpires = undefined;
  user.verificationOTP = undefined;
  await user.save({ validateBeforeSave: false });
  createSendToken(user, 201, res);
});

exports.login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;

  // 1) Check if email and password exist
  if (!email || !password) {
    return next(new AppError('Please provide email and password', 400));
  }
  // 2) Check if user exists and password is correct
  const user = await User.findOne({ email }).select('+password');

  if (user && user.timeForNextAttempt > Date.now()) {
    // console.log(user.timeForNextAttempt, parseISO(user.timeForNextAttempt));
    return next(
      new AppError(
        `You have exceeded your maximum attempt try again in ${formatDistanceToNowStrict(
          user.timeForNextAttempt
        )} time)}`,
        401
      )
    );
  }

  if (user && !(await user.correctPassword(password, user.password))) {
    const failedAttempt = await user.incorrectLogin();
    await user.save({ validateBeforeSave: false });
    if (failedAttempt > 2) {
      return next(
        new AppError(
          `You have ${ALLOWED_LOGIN_ATTEMPTS - failedAttempt} attempts left`,
          401
        )
      );
    }
  }
  if (!user || !(await user.correctPassword(password, user.password))) {
    return next(new AppError('Incorrect email or password', 401));
  }

  if (!user.verified) {
    const OTP = await user.createVerificationToken();

    const message = `Your verification OTP id ${OTP}, expires in one minute`;

    try {
      await sendEmail({
        email: req.body.email,
        subject: 'Verification OTP',
        message,
      });
      await user.save({ validateBeforeSave: false });
      res.status(401).json({
        status: 'failed',
        message:
          'You havent verified your account yet, OTP was sent to your email.',
      });
    } catch (err) {
      user.OTP = undefined;
      user.OTPexpires = undefined;

      await user.save({ validateBeforeSave: false });

      return next(
        new AppError(
          'There was an error sending the email. Try again later!',
          500
        )
      );
    }
  }
  // 3) if everything is ok, send token to client
  createSendToken(user, 200, res);
});

exports.protect = catchAsync(async (req, res, next) => {
  // 1) Getting token and check if it exists
  let token;
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return next(
      new AppError('You are not logged in! Please log in to get access.', 401)
    );
  }

  // 2) Verification token

  const decoded = await promisify(jwt.verify)(token, process.env.JWT_SECRET);

  // 3) Check if user still exists
  const currentUser = await User.findById(decoded.id);
  if (!currentUser) {
    return next(
      new AppError('The user belonging to this user does no longer exist', 401)
    );
  }
  // 4) Check if user changed password after the token was issued
  if (currentUser.changedPasswordAfter(decoded.iat)) {
    return next(
      new AppError('User recently changed password! Please log in again.', 401)
    );
  }

  // GRANT ACCESS TO PROTECTED ROUTE
  req.user = currentUser;
  next();
});

exports.restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError('You do not have permission to perform this action', 403)
      );
    }
    next();
  };
};

exports.forgotPassword = catchAsync(async (req, res, next) => {
  // Get user based on posted email
  const user = await User.findOne({ email: req.body.email });
  if (!user) {
    return next(new AppError('There is no user with email address.', 404));
  }

  // 2) Generate the rando reset token
  const resetToken = user.createPasswordResetToken();
  await user.save({ validateBeforeSave: false });

  // 3) Send it to user's email
  const resetURL = `${req.protocol}://${req.get(
    'host'
  )}/api/v1/users/resetPassword/${resetToken}`;

  const message = `Forgot your password? Submit a PATCH request with your new password and passwordConfirm to : ${resetURL}. \n If you didnt forget your password, please ignore this email!`;

  try {
    await sendEmail({
      email: req.body.email,
      subject: 'Password Reset',
      message,
    });

    res.status(200).json({
      status: 'success',
      message: 'Password reset link to the email',
    });
  } catch (err) {
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;

    return next(
      new AppError(
        'There was an error sending the email. Try again later!',
        500
      )
    );
  }
});
exports.resetPassword = catchAsync(async (req, res, next) => {
  // 1) Get user based on token
  const passwordResetToken = req.params.token;
  const encryptedPasswordResetToken = cryptoUpdate(passwordResetToken);
  const user = await User.findOne({
    passwordResetToken: encryptedPasswordResetToken,
    passwordResetExpires: { $gt: Date.now() },
  });
  // 2) If token has not expired and there is a user, set the new password

  if (!user) {
    return next(new AppError('Token is invalid or has expired', 400));
  }
  user.password = req.body.password;
  user.passwordConfirm = req.body.passwordConfirm;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  await user.save();
  // 3) Update changedPasswordAt Property for the user
  // 4) Log the user in, send JWT
  createSendToken(user, 201, res);
});

exports.updatePassword = catchAsync(async (req, res, next) => {
  const user = await User.findById(req.user._id);
  if (!(await user.correctPassword(req.body.passordCurrent, user.password))) {
    return next(new AppError('Your current password is wrong', 401));
  }
  user.password = req.body.password;
  user.passwordConfirm = req.body.passwordConfirm;
  await user.save();
  createSendToken(user, 200, res);
});
