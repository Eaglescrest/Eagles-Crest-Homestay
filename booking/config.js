/* Eagles Crest Homestay, Kufri: booking settings.

   The Book and Pay pages talk to the Bookings & Bridges booking engine, which keeps
   the calendar for every channel, the prices, the holds and the payments.
     engine    availability, prices, and holding rooms for 30 minutes while the guest pays
     offer     the pay page: what is held, how to pay, and the guest's payment screenshot
     property  Eagles Crest's name in the engine

   The page adds no money up itself: every price shown comes from the engine.
   Only what a guest sees about each room (photo, short lines) is kept here. */
window.EC = {
  engine: 'https://tewmrvleqtzcdtkojepk.supabase.co/functions/v1/engine',
  offer: 'https://tewmrvleqtzcdtkojepk.supabase.co/functions/v1/offer',
  property: 'eaglescrest-kufri',
  book: 'book.html',
  pay: 'pay.html?t=',

  whatsapp: '917718890660',
  phone: '+917718890660',
  phoneShown: '+91 77188 90660',
  maps: 'https://maps.app.goo.gl/SoagDut8xnNpn4MJ9',

  /* Limits for the guest picker. Adults are 5 years and over (the engine's policy).
     Children under 5 stay free and share the parents' bed: the engine books them as
     `infants`, which take no bed. `kids` on each room type below is ours: how many small
     children can share that room's beds (two per bedroom). */
  maxAdults: 12,
  maxChildren: 8,
  maxNights: 30,

  /* What a guest reads about each room type, by the engine's code. A type the engine
     sells that is not listed here still works, with the engine's own name and blurb. */
  rooms: {
    'DELUXE': {
      name: 'Deluxe Room', img: 'images/booking/deluxe.jpg',
      lines: ['King-size bed', 'Private bathroom', 'Mountain view'],
      cap: 2, base: 2, kids: 2,
    },
    'FAMILY-SUITE': {
      name: 'Family Suite', img: 'images/booking/suite.jpg',
      lines: ['2 bedrooms with king-size beds', '2 bathrooms', 'Living and dining room'],
      cap: 5, base: 4, kids: 4,
    },
    /* Ready for the day B&B sells the two suites apart. */
    'AIRY-SUITE': {
      name: 'Airy Family Suite', img: 'images/booking/airy.jpg',
      lines: ['2 bedrooms with king-size beds', '2 bathrooms', 'Wooden ceilings and a terrace'],
      cap: 5, base: 4, kids: 4,
    },
    'SCENIC-SUITE': {
      name: 'Scenic Family Suite', img: 'images/booking/suite.jpg',
      lines: ['2 bedrooms with king-size beds', '2 bathrooms', 'Drawing room and dining room'],
      cap: 5, base: 4, kids: 4,
    },
    'FULL-COTTAGE': {
      name: 'Full Cottage', img: 'images/booking/cottage.jpg',
      lines: ['All 4 rooms for your group', 'Both family suites and both deluxe rooms'],
      cap: 12, base: 12, kids: 8,
    },
  },

  /* While B&B sells one Family Suite type, the guest can still say which suite
     they would like. It goes in the booking note; the desk assigns the room. */
  suitePrefs: [
    { id: 'scenic', label: 'Scenic Suite', note: 'drawing room and dining room' },
    { id: 'airy', label: 'Airy Suite', note: 'wooden ceilings and a private terrace' },
  ],
};
