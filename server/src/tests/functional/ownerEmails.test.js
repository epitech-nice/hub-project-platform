const passport = require('passport');
require('../../app');
const User = require('../../models/User');

const verify = (email, id) =>
  new Promise((resolve, reject) => {
    passport._strategy('microsoft')._verify('a', 'r', { id, displayName: 'Alice', emails: [{ value: email }] }, (err, user) => (err ? reject(err) : resolve(user)));
  });

describe('APP_OWNER_EMAILS', () => {
  const saved = process.env.APP_OWNER_EMAILS;
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => {
    jest.restoreAllMocks();
    if (saved === undefined) delete process.env.APP_OWNER_EMAILS;
    else process.env.APP_OWNER_EMAILS = saved;
  });

  it.each([
    ['a list with spaces after the commas', 'a@epitech.eu, b@epitech.eu ,c@epitech.eu', 'b@epitech.eu'],
    ['a different letter case', 'Owner@Epitech.EU', 'owner@epitech.eu'],
    ['a trailing comma', 'a@epitech.eu,', 'a@epitech.eu'],
  ])('recognizes the owner despite %s', async (_label, list, email) => {
    process.env.APP_OWNER_EMAILS = list;

    const user = await verify(email, `ms-${email}`);

    expect(user.role).toBe('admin');
  });

  it('does not promote an email that is merely absent or empty', async () => {
    process.env.APP_OWNER_EMAILS = 'a@epitech.eu,,';

    const user = await verify('b@epitech.eu', 'ms-b');

    expect(user.role).toBe('student');
    expect(await User.countDocuments({ role: 'admin' })).toBe(0);
  });
});
