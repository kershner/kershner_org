window.adminAdvancedFilter = {
  MODAL_ID: 'af-modal',
  CONFIG_ENDPOINT_PATH: 'advanced-filter/',
  FILTER_PARAM: 'advanced_filter',
  config: null,
  configPromise: null,
  refs: null,

  async init() {
    const changelist = document.getElementById('changelist');
    if (!changelist || !(await this.loadConfig())?.fields.length) return;

    const target = document.getElementById('changelist-filter') || changelist;
    this.addControls(target);
  },

  // Loads field configuration once when it is first needed
  async loadConfig() {
    this.configPromise =
      this.configPromise ||
      fetch(this.endpoint())
        .then(response => {
          if (response.status === 403) return null;
          if (!response.ok) throw new Error('Request failed.');
          return response.json();
        })
        .catch(() => null);
    this.config = await this.configPromise;
    if (!this.config) document.getElementById('af-open')?.remove();
    return this.config;
  },

  // Builds the config URL from the current changelist path
  endpoint() {
    const pathname = window.location.pathname;
    const path = pathname.endsWith('/') ? pathname : `${pathname}/`;
    const endpoint = new URL(`${path}${this.CONFIG_ENDPOINT_PATH}`, window.location.origin);
    const filter = new URLSearchParams(window.location.search).get(this.FILTER_PARAM);
    if (filter) endpoint.searchParams.set(this.FILTER_PARAM, filter);
    return endpoint.href;
  },

  addControls(target) {
    const controls = this.html('<div class="af-controls"></div>');
    const button = this.html('<button type="button" id="af-open" class="button">Advanced Filter</button>');
    const url = new URL(window.location.href);
    const filterIsActive = this.filtersFromUrl().length > 0;

    button.addEventListener('click', () => this.openModal());
    button.classList.toggle('active', filterIsActive);
    controls.appendChild(button);

    if (filterIsActive) {
      const clear = this.html('<a>Clear advanced filters</a>');
      url.searchParams.delete(this.config.query_param);
      url.searchParams.delete('p');
      clear.href = url.href;
      controls.appendChild(clear);
    }

    if (target.id === 'changelist-filter') {
      target.appendChild(controls);
    } else {
      target.prepend(controls);
    }
  },

  // Central collection of modal elements referenced by the other methods
  modalRefs(modal) {
    return {
      search: modal.querySelector('[data-af-search]'),
      list: modal.querySelector('[data-af-list]'),
      selected: modal.querySelector('[data-af-selected]'),
      help: modal.querySelector('[data-af-help]'),
      indicator: modal.querySelector('[data-af-indicator]'),
      error: modal.querySelector('[data-af-error]'),
      cancel: modal.querySelector('[data-af-cancel]'),
      submit: modal.querySelector('[data-af-submit]'),
      rowTemplate: modal.querySelector('[data-af-row-template]'),
    };
  },

  // Builds the modal, connects its controls, and renders the field list
  async openModal() {
    if (!(await this.loadConfig())) return;

    const modal = this.html(this.config.html);

    this.closeModal();
    this.refs = this.modalRefs(modal);

    this.refs.cancel.addEventListener('click', () => this.closeModal());
    this.refs.submit.addEventListener('click', () => this.submit());
    this.refs.search.addEventListener('input', () => this.filterFieldList());

    modal.addEventListener('click', event => {
      if (event.target === modal) this.closeModal();
    });
    modal.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.closeModal();
    });

    document.body.appendChild(modal);

    this.refreshSelectedState();
    this.filterFieldList();

    this.filtersFromUrl().forEach(filter => {
      this.addField(filter.field, filter);
    });
    this.refs.search.focus();
  },

  // Removes the current modal from the page
  closeModal() {
    const modal = document.getElementById(this.MODAL_ID);
    if (modal) {
      modal.remove();
      document.getElementById('af-open')?.focus();
    }
    this.refs = null;
  },

  // Filters fields by name or label and rebuilds the field row list
  filterFieldList() {
    const needle = this.refs.search.value.trim().toLowerCase();
    const fields = this.config.fields.filter(
      field => field.name.toLowerCase().includes(needle) || field.label.toLowerCase().includes(needle)
    );

    this.refs.list.replaceChildren();

    if (!fields.length) {
      this.refs.list.appendChild(this.html('<p class="af-empty">No fields available.</p>'));
      return;
    }

    fields.forEach(field => {
      const button = this.html('<button type="button" class="af-field"></button>');
      button.textContent = field.label;
      const isSelected = this.refs.selected.querySelector(
        `[data-field="${field.name}"]`
      );

      button.classList.toggle('af-field-selected', Boolean(isSelected));
      button.addEventListener('click', () => this.addField(field));

      this.refs.list.appendChild(button);
    });
  },

  // Adds a row for the selected field and initializes its form controls
  addField(field, filter = null) {
    if (this.refs.selected.querySelector(`[data-field="${field.name}"]`)) return;

    const row = this.refs.rowTemplate.content.firstElementChild.cloneNode(true);
    const widget = this.html(field.html);
    const lookup = row.querySelector('[data-af-lookup]');
    const regularWidget = row.querySelector('[data-af-regular-widget]');
    const emptyWidget = row.querySelector('[data-af-empty-value]');

    row.dataset.field = field.name;
    row.querySelector('[data-af-label]').textContent = field.label;
    row.querySelector('[data-af-type]').textContent = field.field_type;
    lookup.append(...field.lookups.map(value => new Option(value.replace(/^af_/, ''), value)));
    regularWidget.appendChild(widget);
    const select = widget.matches('select') ? widget : widget.querySelector('select');
    const temporalInput = widget.matches('input[type=date], input[type=time], input[type=datetime-local]');
    const originalType = widget.type;
    lookup.addEventListener('change', () => {
      if (select && lookup.value !== 'empty') {
        this.setSelectMultiplicity(select, lookup.value === 'in');
      }
      if (temporalInput) widget.type = lookup.value === 'in' ? 'text' : originalType;
      regularWidget.hidden = lookup.value === 'empty';
      emptyWidget.hidden = lookup.value !== 'empty';
    });

    // Row delete btn click event
    row.querySelector('[data-af-remove]').addEventListener('click', () => {
      row.remove();
      this.refreshSelectedState();
      this.filterFieldList();
    });

    this.resetWidget(widget);

    this.refs.selected.appendChild(row);

    // Populate field rows if a filter is already active
    if (filter) {
      lookup.value = filter.lookup;
    }
    lookup.dispatchEvent(new Event('change'));
    if (filter) {
      if (filter.lookup === 'empty') {
        emptyWidget.value = filter.value;
      } else {
        this.populateWidget(widget, field.name, filter.value);
      }
    }

    this.initAdminWidgets(row);

    this.refreshSelectedState();
    this.filterFieldList();
  },

  // Validates the selected filters before applying them to the URL
  submit() {
    this.hideError();

    if (!this.refs.selected.querySelector('.af-row')) {
      this.showError('Select at least one field.');
      return;
    }

    const filters = this.filtersFrom();

    if (filters.some(({ value }) => Array.isArray(value) ? !value.length : !value)) {
      this.showError('Enter a value for each selected field.');
      return;
    }

    this.redirectWithFilters(filters);
  },

  // Replaces existing advanced filters and redirects to the updated URL
  redirectWithFilters(filters) {
    const url = new URL(window.location.href);

    url.searchParams.delete('p');
    url.searchParams.set(this.config.query_param, JSON.stringify(filters));
    window.location.href = url.href;
  },

  // Displays a validation error in the modal
  showError(message) {
    this.refs.error.textContent = message;
    this.refs.error.classList.remove('hidden');
  },

  // Clears and hides the current validation error
  hideError() {
    this.refs.error.textContent = '';
    this.refs.error.classList.add('hidden');
  },

  // Reads the field, lookup, and value from each selected row
  filtersFrom() {
    return Array.from(this.refs.selected.querySelectorAll('.af-row')).map(row => {
      const lookup = row.querySelector('.af-lookup').value;
      const multiSelect = row.querySelector('[data-af-regular-widget] select[multiple]');
      let value;
      if (lookup === 'empty') {
        value = row.querySelector('[data-af-empty-value]').value;
      } else if (lookup === 'in' && multiSelect) {
        value = Array.from(multiSelect.selectedOptions, option => option.value);
      } else {
        value = this.serializedValue(row.dataset.field, this.valuesFrom(row));
      }

      return {
        field: row.dataset.field,
        lookup,
        value,
      };
    });
  },

  // Combines direct, split, or multiple values into one filter value
  serializedValue(fieldName, values) {
    if (values[fieldName]) {
      return values[fieldName].join(',');
    }

    const parts = Object.entries(values)
      .filter(([key]) => key.startsWith(`${fieldName}_`))
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([, value]) => value)
      .filter(Boolean);

    if (parts.length) {
      return parts.join(' ');
    }

    return Object.values(values).flat().filter(Boolean).join(',');
  },

  // Groups the row's submitted values by form field name
  valuesFrom(row) {
    const values = {};

    row.querySelectorAll('input, select, textarea').forEach(field => {
      if (!field.name || field.matches('.af-lookup')) return;
      if ((field.type === 'checkbox' || field.type === 'radio') && !field.checked) return;

      values[field.name] ||= [];
      if (field.multiple && field.selectedOptions) {
        values[field.name].push(...Array.from(field.selectedOptions, option => option.value));
      } else {
        values[field.name].push(field.value);
      }
    });

    return values;
  },

  // Returns advanced filters from the current URL
  filtersFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const payload = params.get(this.config.query_param);
    if (!payload) return [];

    try {
      const filters = JSON.parse(payload);
      if (!Array.isArray(filters)) return [];
      return filters.flatMap(filter => {
        const field = this.config.fields.find(entry => entry.name === filter?.field);
        const valueIsList = filter?.lookup === 'in' && Array.isArray(filter.value);
        if (!field?.lookups.includes(filter.lookup) || (!valueIsList && typeof filter.value !== 'string')) return [];
        return [{ field, lookup: filter.lookup, value: filter.value }];
      });
    } catch {
      return [];
    }
  },

  // Restores a serialized URL value to a cloned Django form widget
  populateWidget(widget, fieldName, value) {
    const controls = [widget, ...widget.querySelectorAll('input, select, textarea')]
      .filter(control =>
        control.name === fieldName || control.name?.startsWith(`${fieldName}_`)
      );
    const split = controls.some(control => control.name !== fieldName);
    const values = Array.isArray(value) ? value : value.split(split ? ' ' : ',');

    controls.forEach((control, index) => {
      if (control.type === 'checkbox' || control.type === 'radio') {
        control.checked = values.includes(control.value);
      } else if (control.multiple) {
        Array.from(control.options).forEach(option => {
          option.selected = values.includes(option.value);
        });
      } else {
        control.value = split ? values[index] || '' : String(value);
      }

      control.dispatchEvent(new Event('change', { bubbles: true }));
    });
  },

  // Initializes extra Django admin widget JS when new field rows are added
  initAdminWidgets(root) {
    const $ = window.django && window.django.jQuery;

    // Django's injected Select2 widgets use its bundled jQuery.
    if (!$) return;

    if ($.fn.djangoAdminSelect2) {
      $(root).find('.admin-autocomplete').djangoAdminSelect2();
    }
  },

  setSelectMultiplicity(select, multiple) {
    if (select.multiple === multiple) return;
    const $ = window.django?.jQuery;
    const autocomplete = $ && $(select).hasClass('select2-hidden-accessible');
    if (autocomplete) $(select).select2('destroy');
    select.multiple = multiple;
    if (multiple) {
      Array.from(select.selectedOptions).forEach(option => {
        if (option.value === '') option.selected = false;
      });
    }
    if (autocomplete) $(select).djangoAdminSelect2();
  },

  // Updates the help text, selected count, and submit button
  refreshSelectedState() {
    const count = this.refs.selected.querySelectorAll('.af-row').length;

    this.refs.help.hidden = count > 0;
    this.refs.indicator.hidden = count === 0;
    this.refs.indicator.textContent = `${count} field${count === 1 ? '' : 's'} selected`;
    this.refs.submit.disabled = count === 0;
    if (count === 0) this.hideError();
  },

  // Clears cloned input values
  resetWidget(root) {
    root.querySelectorAll('input, textarea').forEach(field => {
      if (['button', 'submit', 'reset'].includes(field.type)) return;

      if (field.type === 'checkbox' || field.type === 'radio') {
        field.checked = false;
      } else {
        field.value = '';
        field.removeAttribute('value');
      }
    });
  },

  // Converts an HTML string into a DOM node
  html(markup) {
    const node = document.createElement('div');
    node.innerHTML = markup.trim();
    return node.firstElementChild;
  },

};

document.addEventListener('DOMContentLoaded', () => {
  window.adminAdvancedFilter.init();
});
