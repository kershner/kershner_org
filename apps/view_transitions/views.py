from django.shortcuts import render
from django.views.decorators.http import require_safe


PRODUCTS = (
    ('Homeware', '24', 'amber', 'Glazed ceramic'),
    ('Lighting', '89', 'violet', 'Powder-coated steel'),
    ('Textiles', '58', 'mint', 'Woven cotton'),
)

PLACEHOLDER_COPY = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.'

EDITORIAL_PAGES = {
    'journal': (
        'Sample Article {number:02d}', PLACEHOLDER_COPY,
        (
            ('Arrangement', 'Start with one object and leave some room around it. Try placing a small piece next to a larger one, then step back to see how the two shapes sit together.'),
            ('Color and texture', 'A quiet palette gives different materials room to stand out. Pair a matte finish with something woven, or repeat one color in a few places to tie the arrangement together.'),
        ),
    ),
    'about': (
        'About the Demo Shop', 'Django renders the catalog, product, and editorial pages on the server. Ordinary links navigate between them, and the browser animates the outgoing and incoming pages with the native View Transitions API.',
        (
            ('The collection', 'The sample catalog mixes homeware, lighting, and textiles. Each product has a detail page with a CSS placeholder tile, a sample price, and a short description.'),
            ('Try a shared element', 'Choose Shared product tiles in Settings and open a product from the catalog. The browser matches the tile across the two documents and animates it into the detail layout.'),
        ),
    ),
    'contact': (
        'Contact', 'Sample contact information for the Demo Shop.',
        (
            ('General inquiries', 'Sample email: hello@example.com. For product questions, include the product name and the collection where you found it.'),
            ('Example support hours', 'Monday through Friday, 9 a.m. to 5 p.m. Messages received outside those hours would be answered the next business day.'),
        ),
    ),
}


def product_data(number):
    category, price, tone, material = PRODUCTS[number % len(PRODUCTS)]
    return {
        'number': number, 'name': f'Sample Product {number + 1:02d}',
        'category': category, 'price': price, 'tone': tone, 'material': material,
        'description': PLACEHOLDER_COPY,
    }


def product_range(start, count):
    return [product_data(number) for number in range(start, start + count)]


@require_safe
def catalog(request, number=None):
    is_home = number is None
    number = number or 0
    size = len(PRODUCTS)
    products = product_range(number * size, size)
    offset = number % size
    # The home page already shows the first product of the next collection as featured.
    preview_start = (number + 1) * size + int(is_home)
    return render(request, 'view_transitions/store.html', {
        'layout': 'catalog', 'title': 'Demo Shop' if is_home else f'Collection {number + 1:02d}',
        'is_playground_home': is_home,
        'products': products[offset:] + products[:offset],
        'next_collection': number + 1,
        'featured': product_data(size) if is_home else None,
        'more_collections': (1, 2) if is_home else (),
        'preview_products': product_range(preview_start, size),
    })


@require_safe
def product(request, number):
    item = product_data(number)
    return render(request, 'view_transitions/store.html', {
        'layout': 'product', 'title': item['name'], 'item': item,
        'products': product_range(number + 1, 2),
        'collection': number // len(PRODUCTS),
    })


@require_safe
def editorial(request, section='journal', number=0):
    title, intro, paragraphs = EDITORIAL_PAGES[section]
    return render(request, 'view_transitions/store.html', {
        'layout': 'editorial', 'title': title.format(number=number + 1), 'intro': intro,
        'section': section, 'item': product_data(number), 'paragraphs': paragraphs,
        'products': product_range(number + 1, 2),
        'next_journal': number + 1,
    })
