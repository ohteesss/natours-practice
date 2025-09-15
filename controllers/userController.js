const catchAsync = require('../utils/catchAsync');

const multer = require('multer');
const { v2: cloudinary } = require('cloudinary');

const User = require('./../models/userModel');
const AppError = require('./../utils/appError');
const filterObj = require('./../utils/filterObj');
const factory = require('./handlerFactory');

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// const multerStorage = multer.diskStorage({
//   destination: (req, file, cb) => {
//     cb(null, 'public/img/users');
//   },
//   filename: (req, file, cb) => {
//     const ext = file.mimetype.split('/')[1];
//     cb(null, `user-${req.user.id}-${Date.now()}.${ext}`);
//   },
// });

const multerStorage = multer.memoryStorage();

const multerFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image')) {
    cb(null, true);
  } else {
    cb(new AppError('Not an image! Please upload only images', 400), false);
  }
};

const upload = multer({
  storage: multerStorage,
  fileFilter: multerFilter,
});

exports.uploadUserPhoto = upload.single('photo');

exports.uploadImageToCloudinary = async (req, res, next) => {
  if (!req.file) return next(new AppError('Please upload an image', 400));
  console.log(req.file);
  try {
    const stream = await cloudinary.uploader.upload_stream(
      {
        folder: 'users',
        public_id: `${req.user.id}-${Date.now()}`,
        format: 'jpg',
      },
      (error, result) => {
        if (error) {
          return next(new AppError('Error uploading image to Cloudinary', 500));
        }

        req.file.filename = result.display_name;
        next();
      }
    );

    stream.end(req.file.buffer);
  } catch (err) {
    return next(new AppError('Error uploading image to Cloudinary', 500));
  }
};

// exports.resizeUserPhoto = (req, res, next) => {
//   if (!req.file) return next();

//   req.file.filename = `user-${req.user.id}-${Date.now()}`;

// sharp(req.file.buffer)
//   .resize(500, 500)
//   .toFormat('jpeg')
//   .jpeg({ quality: 90 })
//   .toFile(`public/img/users/${req.file.filename}`);

//   next();
// };

exports.getMe = (req, res, next) => {
  req.params.id = req.user.id;
  next();
};

exports.updateMe = catchAsync(async (req, res, next) => {
  console.log(req.file);
  console.log(req.body);

  // Create error if user POSTs password data
  if (req.body.password || req.body.passwordConfirm) {
    return next(
      new AppError(
        'This route is not for password updates. Please use /updatePassword',
        400
      )
    );
  }
  // 2) Update user document
  const filteredBody = filterObj(req.body, 'name', 'email');
  if (req.file) filteredBody.photo = req.file.filename;
  const updatedUser = await User.findByIdAndUpdate(req.user.id, filteredBody, {
    new: true,
    runValidators: true,
  }).select('name');

  res.status(200).json({
    status: 'success',
    data: {
      user: updatedUser,
    },
  });
});

exports.deleteMe = catchAsync(async (req, res, next) => {
  await User.findByIdAndUpdate(req.user.id, {
    active: false,
  });

  res.status(204).json({
    status: 'success',
    data: null,
  });
});

exports.createUser = (req, res) => {
  res.status(500).json({
    status: 'error',
    message: 'This route is not defined! Please use /signup instead ',
  });
};

exports.getUser = factory.getOne(User);
exports.getAllUsers = factory.getAll(User);
exports.deleteUser = factory.deleteOne(User);

exports.updateUser = factory.updateOne(User);
