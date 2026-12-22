#define _GNU_SOURCE
#include <langinfo.h>
#include <locale.h>
#include <stdio.h>
#include <stdlib.h>
#include <strings.h>

static const char *const candidate_locales[] = {
    "yi_US",
    "yi_US.CP1255",
    "yi_US.cp1255",
    "yi_US@cp1255",
    "yi_US.1255",
    NULL
};

int main(void) {
    int cp1255_locale_available = 0;

    for (size_t i = 0; candidate_locales[i] != NULL; ++i) {
        locale_t locale = newlocale(LC_CTYPE_MASK, candidate_locales[i], (locale_t)0);
        if (locale == (locale_t)0) {
            continue;
        }

        const char *codeset = nl_langinfo_l(CODESET, locale);
        printf("Locale %s resolves with codeset %s\n",
               candidate_locales[i], codeset ? codeset : "(unknown)");

        if (codeset &&
            (strcasecmp(codeset, "CP1255") == 0 ||
             strcasecmp(codeset, "IBM-1255") == 0)) {
            cp1255_locale_available = 1;
        }

        freelocale(locale);
    }

    if (cp1255_locale_available) {
        fputs("FAIL: the vulnerable CP1255 yi_US locale is available in the runtime image\n",
              stderr);
        return EXIT_FAILURE;
    }

    puts("PASS: no yi_US locale using CP1255 can be resolved in this runtime root filesystem");
    return EXIT_SUCCESS;
}
