const express = require('express');

const {
  getAllTours,
  createTour,
  getTour,
  updateTour,
  deleteTour,
  checkBody,
  aliasTopTours,
  getTourStats,
  getMonthlyPlan,
  getToursWithin,
  getDistances,
  uploadTourImagesToCloudinary,
  uploadTourImages,
} = require('./../controllers/tourController');

const { protect, restrictTo } = require('./../controllers/authController');

const reviewRouter = require('./reviewRoutes');
const { createReview } = require('../controllers/reviewController');

const tourRouter = express.Router();

tourRouter.use('/:tourId/reviews', reviewRouter);

tourRouter.route('/top-5-cheap').get(aliasTopTours, getAllTours);

tourRouter.route('/tour-stats').get(getTourStats);
tourRouter
  .route('/monthly-plan/:year')
  .get(protect, restrictTo('lead-guide', 'admin'), getMonthlyPlan);

tourRouter
  .route('/tours-within/:distance/center/:latlng/unit/:unit')
  .get(getToursWithin);

tourRouter.route('/distances/:latlng/unit/:unit').get(getDistances);

tourRouter
  .route('/')
  .get(getAllTours)
  .post(protect, restrictTo('lead-guide', 'admin'), checkBody, createTour);

tourRouter
  .route('/:id')
  .get(getTour)
  .patch(
    protect,
    restrictTo('admin', 'lead-guide'),
    uploadTourImages,
    uploadTourImagesToCloudinary,
    updateTour
  )
  .delete(protect, restrictTo('admin', 'lead-guide'), deleteTour);

tourRouter
  .route('/:tourId/reviews')
  .post(protect, restrictTo('user'), createReview);

module.exports = tourRouter;
